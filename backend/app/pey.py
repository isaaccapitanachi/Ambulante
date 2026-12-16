"""Cliente de la API CoDi de pey y verificación de firma Standard Webhooks.

Documentación de referencia: https://docs.pey.mx
- Base URL producción: https://api.pey.mx
- Crear QR CoDi: POST /codi/qr
- Consultar transacciones de QR: GET /transaction/codi/qr/{codiQrId}
- Consultar transacción: GET /transaction/{transactionId}
- Consultar cuenta bancaria: GET /bank-account/{bankAccountId}
- Webhooks: Standard Webhooks (HMAC-SHA256 con headers webhook-id, webhook-timestamp, webhook-signature)
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import json
import re
import time
from dataclasses import dataclass
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Mapping

import httpx

NUM_REF_PATTERN = re.compile(r"^[0-9]{1,7}$")
CLABE_PATTERN = re.compile(r"^[0-9]{18}$")
CLABE_WEIGHTS = (3, 7, 1) * 6
MAX_CONCEPT_LENGTH = 40
MIN_NONZERO_EXPIRATION_SECONDS = 360


def validate_mexican_clabe(clabe: str) -> str:
    """Valida formato de 18 dígitos y dígito verificador oficial de Banxico."""
    cleaned = clabe.strip()
    if not CLABE_PATTERN.match(cleaned):
        raise ValueError("La CLABE debe contener exactamente 18 dígitos numéricos.")
    weighted_sum = sum((int(d) * w) % 10 for d, w in zip(cleaned[:17], CLABE_WEIGHTS[:17])) % 10
    expected_check = (10 - weighted_sum) % 10
    if int(cleaned[17]) != expected_check:
        raise ValueError(
            "La CLABE no es válida: el dígito verificador de Banxico no coincide. Revisa los 18 dígitos."
        )
    return cleaned


class PeyError(RuntimeError):
    """Error base de integración con pey."""


class PeyConfigError(PeyError):
    """Faltan credenciales o configuración requerida de pey."""


class PeyAPIError(PeyError):
    """Error retornado por la API HTTP de pey o fallo de conectividad."""

    def __init__(
        self,
        message: str,
        *,
        status_code: int | None = None,
        response_body: Any = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.response_body = response_body


class WebhookVerificationError(ValueError):
    """La firma, los encabezados o el timestamp del webhook no son válidos."""


@dataclass(frozen=True, slots=True)
class PeyCodiQrResponse:
    """Respuesta normalizada al crear un código QR CoDi en pey."""

    codi_qr_id: str
    qr_string: str | None
    qr_image: str | None
    bank_account_id: str | None
    raw: dict[str, Any]


@dataclass(frozen=True, slots=True)
class PeyBankAccountResponse:
    """Respuesta normalizada al registrar una cuenta bancaria en pey (`POST /bank-account`)."""

    bank_account_id: str
    codi_status: str
    raw: dict[str, Any]


@dataclass(frozen=True, slots=True)
class VerifiedWebhook:
    """Resultado de un webhook de pey verificado criptográficamente."""

    webhook_id: str
    timestamp: int
    payload: dict[str, Any]


def _decode_webhook_secret(secret: str) -> bytes:
    """Decodifica el secreto Standard Webhooks desde base64 (acepta prefijo opcional whsec_)."""
    cleaned = secret.strip()
    if not cleaned:
        raise PeyConfigError("PEY_WEBHOOK_SECRET no está configurado.")

    if cleaned.startswith("whsec_"):
        cleaned = cleaned[len("whsec_") :]

    try:
        decoded = base64.b64decode(cleaned, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise WebhookVerificationError("El formato base64 de PEY_WEBHOOK_SECRET es inválido.") from exc

    if not decoded:
        raise WebhookVerificationError("PEY_WEBHOOK_SECRET decodificado está vacío.")
    return decoded


def compute_webhook_signature(
    secret: str,
    webhook_id: str,
    webhook_timestamp: str | int,
    raw_body: bytes | str,
) -> str:
    """Calcula la firma Standard Webhooks (`v1,<base64>`) para `{id}.{timestamp}.{body}`."""
    secret_bytes = _decode_webhook_secret(secret)
    body_bytes = raw_body.encode("utf-8") if isinstance(raw_body, str) else raw_body
    signed_content = f"{webhook_id}.{webhook_timestamp}.".encode("utf-8") + body_bytes
    digest = hmac.new(secret_bytes, signed_content, hashlib.sha256).digest()
    encoded = base64.b64encode(digest).decode("ascii")
    return f"v1,{encoded}"


def verify_pey_webhook(
    *,
    raw_body: bytes,
    headers: Mapping[str, str],
    secret: str,
    tolerance_seconds: int = 300,
    now_timestamp: int | None = None,
) -> VerifiedWebhook:
    """Verifica la firma Standard Webhooks enviada por pey y devuelve el payload parseado.

    Reglas de seguridad (Standard Webhooks):
    1. Requiere headers `webhook-id`, `webhook-timestamp` y `webhook-signature`.
    2. Rechaza timestamps fuera de la ventana anti-replay (por defecto +/- 5 minutos).
    3. Reconstruye `{webhook-id}.{webhook-timestamp}.{raw_body}` y verifica HMAC-SHA256
       en tiempo constante contra las firmas `v1,<base64>` recibidas.
    """
    normalized_headers = {k.lower(): v.strip() for k, v in headers.items() if v is not None}

    webhook_id = normalized_headers.get("webhook-id", "")
    timestamp_raw = normalized_headers.get("webhook-timestamp", "")
    signature_header = normalized_headers.get("webhook-signature", "")

    if not webhook_id or not timestamp_raw or not signature_header:
        raise WebhookVerificationError(
            "Faltan encabezados requeridos de Standard Webhooks "
            "(webhook-id, webhook-timestamp, webhook-signature)."
        )

    try:
        timestamp = int(timestamp_raw)
    except ValueError as exc:
        raise WebhookVerificationError("webhook-timestamp no es un entero Unix válido.") from exc

    current_ts = int(time.time()) if now_timestamp is None else int(now_timestamp)
    if abs(current_ts - timestamp) > tolerance_seconds:
        raise WebhookVerificationError(
            f"webhook-timestamp fuera de la ventana permitida de {tolerance_seconds}s (anti-replay)."
        )

    expected_v1 = compute_webhook_signature(secret, webhook_id, timestamp_raw, raw_body)
    expected_sig_value = expected_v1.split(",", 1)[1]

    matched = False
    for token in signature_header.split():
        parts = token.split(",", 1)
        if len(parts) != 2:
            continue
        version, candidate_sig = parts[0].strip(), parts[1].strip()
        if version == "v1" and hmac.compare_digest(expected_sig_value, candidate_sig):
            matched = True
            break

    if not matched:
        raise WebhookVerificationError("Firma webhook-signature inválida.")

    try:
        payload = json.loads(raw_body.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise WebhookVerificationError("El cuerpo del webhook no es JSON UTF-8 válido.") from exc

    if not isinstance(payload, dict):
        raise WebhookVerificationError("El cuerpo JSON del webhook debe ser un objeto.")

    return VerifiedWebhook(webhook_id=webhook_id, timestamp=timestamp, payload=payload)


class PeyClient:
    """Cliente asíncrono para consumir los endpoints de producción de la API de pey."""

    def __init__(
        self,
        *,
        api_key: str,
        base_url: str = "https://api.pey.mx",
        timeout_seconds: float = 15.0,
        http_client: httpx.AsyncClient | None = None,
    ) -> None:
        self.api_key = api_key.strip()
        self.base_url = base_url.rstrip("/")
        self.timeout_seconds = timeout_seconds
        self._external_client = http_client

    def _require_api_key(self) -> str:
        if not self.api_key:
            raise PeyConfigError(
                "PEY_API_KEY no está configurado. Define PEY_API_KEY en tu archivo .env "
                "(obtenido desde https://pey.build/portal)."
            )
        return self.api_key

    def _headers(self) -> dict[str, str]:
        return {
            "Authorization": f"Bearer {self._require_api_key()}",
            "Content-Type": "application/json",
            "Accept": "application/json",
        }

    async def _request(
        self,
        method: str,
        path: str,
        *,
        json_body: dict[str, Any] | None = None,
    ) -> Any:
        url = f"{self.base_url}{path}"
        headers = self._headers()

        try:
            if self._external_client is not None:
                response = await self._external_client.request(
                    method, url, headers=headers, json=json_body
                )
            else:
                async with httpx.AsyncClient(timeout=self.timeout_seconds) as client:
                    response = await client.request(
                        method, url, headers=headers, json=json_body
                    )
        except httpx.TimeoutException as exc:
            raise PeyAPIError(
                f"Timeout al conectar con pey ({method} {path}).",
                status_code=504,
            ) from exc
        except httpx.HTTPError as exc:
            raise PeyAPIError(
                f"Error de red al conectar con pey ({method} {path}): {exc}",
                status_code=502,
            ) from exc

        try:
            body: Any = response.json()
        except ValueError:
            body = response.text

        if response.status_code >= 400:
            detail: str | None = None
            if isinstance(body, dict):
                err_obj = body.get("error")
                if isinstance(err_obj, dict):
                    err_msg = err_obj.get("message")
                    err_type = err_obj.get("type")
                    if err_msg and err_type:
                        detail = f"{err_msg} ({err_type})"
                    elif err_msg:
                        detail = str(err_msg)
                if not detail and body.get("message"):
                    detail = str(body.get("message"))
            if not detail:
                detail = str(body) if body else "sin detalle"
            raise PeyAPIError(
                f"Error de la API de pey ({response.status_code}): {detail}",
                status_code=response.status_code,
                response_body=body,
            )

        return body

    async def create_codi_qr(
        self,
        *,
        amount: Decimal | float | int,
        concept: str,
        expiration: int = 600,
        num_ref: str = "0",
        generate_image: bool = True,
        bank_account_id: str | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> PeyCodiQrResponse:
        """Crea un mensaje de cobro CoDi QR vía `POST https://api.pey.mx/codi/qr`."""
        quantized_amount = Decimal(str(amount)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        if quantized_amount < Decimal("0.00"):
            raise ValueError("El monto del cobro no puede ser negativo.")

        cleaned_concept = concept.strip()
        if not cleaned_concept:
            raise ValueError("El concepto del cobro no puede estar vacío.")
        if len(cleaned_concept) > MAX_CONCEPT_LENGTH:
            raise ValueError(
                f"El concepto excede el máximo de {MAX_CONCEPT_LENGTH} caracteres permitido por CoDi/pey."
            )

        if expiration != 0 and expiration < MIN_NONZERO_EXPIRATION_SECONDS:
            raise ValueError(
                f"La expiración debe ser 0 (sin expiración) o al menos "
                f"{MIN_NONZERO_EXPIRATION_SECONDS} segundos según la API de pey."
            )

        if not NUM_REF_PATTERN.match(num_ref):
            raise ValueError("numRef debe contener entre 1 y 7 dígitos numéricos (^[0-9]{1,7}$).")

        payload: dict[str, Any] = {
            "amount": float(quantized_amount),
            "concept": cleaned_concept,
            "expiration": expiration,
            "numRef": num_ref,
            "generateImage": generate_image,
        }
        if bank_account_id:
            payload["bankAccountId"] = bank_account_id.strip()
        if metadata:
            payload["metadata"] = metadata

        data = await self._request("POST", "/codi/qr", json_body=payload)
        if not isinstance(data, dict):
            raise PeyAPIError("Respuesta inesperada de pey al crear QR CoDi.", response_body=data)

        codi_qr_id = data.get("codiQrId") or data.get("id")
        if not codi_qr_id or not isinstance(codi_qr_id, str):
            raise PeyAPIError(
                "La respuesta de pey no incluyó codiQrId.",
                response_body=data,
            )

        qr_string = data.get("qrString") or data.get("qrData") or data.get("qr")
        qr_image = data.get("qrImage")
        resolved_bank_account_id = data.get("bankAccountId") or bank_account_id

        return PeyCodiQrResponse(
            codi_qr_id=codi_qr_id,
            qr_string=qr_string if isinstance(qr_string, str) else None,
            qr_image=qr_image if isinstance(qr_image, str) else None,
            bank_account_id=(
                resolved_bank_account_id if isinstance(resolved_bank_account_id, str) else None
            ),
            raw=data,
        )

    async def get_transaction(self, transaction_id: str) -> dict[str, Any]:
        """Consulta el detalle de una transacción específica (`GET /transaction/{id}`)."""
        data = await self._request("GET", f"/transaction/{transaction_id}")
        if not isinstance(data, dict):
            raise PeyAPIError("Respuesta inesperada al consultar transacción.", response_body=data)
        return data

    async def get_qr_transactions(self, codi_qr_id: str) -> Any:
        """Consulta transacciones asociadas a un QR CoDi (`GET /transaction/codi/qr/{id}`)."""
        return await self._request("GET", f"/transaction/codi/qr/{codi_qr_id}")

    async def register_bank_account(
        self,
        *,
        alias: str,
        name: str,
        clabe: str,
        entity: str = "PERSON",
        tax_id: str | None = None,
    ) -> PeyBankAccountResponse:
        """Registra una cuenta bancaria CLABE en pey (`POST https://api.pey.mx/bank-account`).

        Pey valida el dígito verificador y que el banco soporte CoDi en Banxico.
        Las cuentas nuevas inician en `PENDING` hasta que Banxico las activa (`ACTIVE`).
        """
        validated_clabe = validate_mexican_clabe(clabe)
        cleaned_alias = alias.strip()[:255]
        cleaned_name = name.strip()[:255]
        normalized_entity = entity.strip().upper()
        if normalized_entity not in ("PERSON", "BUSINESS"):
            raise ValueError('entity debe ser "PERSON" o "BUSINESS".')

        payload: dict[str, Any] = {
            "alias": cleaned_alias,
            "name": cleaned_name,
            "clabe": validated_clabe,
            "entity": normalized_entity,
        }
        if tax_id and tax_id.strip():
            cleaned_rfc = tax_id.strip().upper()
            if 12 <= len(cleaned_rfc) <= 13:
                payload["taxId"] = cleaned_rfc

        data = await self._request("POST", "/bank-account", json_body=payload)
        if not isinstance(data, dict):
            raise PeyAPIError("Respuesta inesperada de pey al registrar cuenta bancaria.", response_body=data)

        bank_account_id = data.get("id")
        if not bank_account_id or not isinstance(bank_account_id, str):
            raise PeyAPIError(
                "La respuesta de pey no incluyó el identificador `id` de la cuenta bancaria.",
                response_body=data,
            )
        codi_status = str(data.get("codiStatus") or "PENDING").upper()
        return PeyBankAccountResponse(
            bank_account_id=bank_account_id,
            codi_status=codi_status,
            raw=data,
        )

    async def get_bank_account(self, bank_account_id: str) -> dict[str, Any]:
        """Consulta estado CoDi de una cuenta bancaria (`GET /bank-account/{id}`)."""
        data = await self._request("GET", f"/bank-account/{bank_account_id}")
        if not isinstance(data, dict):
            raise PeyAPIError("Respuesta inesperada al consultar cuenta bancaria.", response_body=data)
        return data
