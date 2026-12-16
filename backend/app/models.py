"""Modelos Pydantic para cobros CoDi, artículos de venta y respuestas de webhook."""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal, ROUND_HALF_UP
from enum import Enum
from typing import Any

from pydantic import BaseModel, Field, field_validator, model_validator

from app.pey import MAX_CONCEPT_LENGTH, MIN_NONZERO_EXPIRATION_SECONDS, NUM_REF_PATTERN

CODI_FAST_PAYMENT_MAX_MXN = Decimal("8000.00")


def quantize_mxn(value: Decimal | float | int | str) -> Decimal:
    return Decimal(str(value)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


class PaymentStatus(str, Enum):
    PENDING = "pending"
    PAID = "paid"
    EXPIRED = "expired"
    FAILED = "failed"


class SaleItem(BaseModel):
    """Artículo incluido en la venta (útil para descontar inventario al confirmarse el pago)."""

    product_id: str = Field(min_length=1, max_length=100)
    name: str = Field(min_length=1, max_length=120)
    quantity: int = Field(ge=1)
    unit_price: Decimal = Field(gt=Decimal("0.00"))

    @field_validator("unit_price")
    @classmethod
    def _quantize_price(cls, value: Decimal) -> Decimal:
        return quantize_mxn(value)

    @property
    def subtotal(self) -> Decimal:
        return quantize_mxn(self.unit_price * self.quantity)


class CreateCodiPaymentRequest(BaseModel):
    """Solicitud del frontend o servicio de ventas para generar un cobro CoDi QR."""

    amount: Decimal | None = Field(
        default=None,
        gt=Decimal("0.00"),
        le=CODI_FAST_PAYMENT_MAX_MXN,
        description="Monto en MXN (entre 0.01 y 8000.00). Opcional si se envían items.",
    )
    concept: str = Field(
        default="Compra Ambulante",
        min_length=1,
        max_length=MAX_CONCEPT_LENGTH,
        description="Concepto visible en la app bancaria (máximo 40 caracteres).",
    )
    expiration_seconds: int = Field(
        default=600,
        ge=0,
        le=86400,
        description="Expiración del QR en segundos (0 = sin expiración, o mínimo 360).",
    )
    num_ref: str | None = Field(
        default=None,
        description="Referencia numérica de 1 a 7 dígitos; si se omite se genera automáticamente.",
    )
    sale_id: str | None = Field(
        default=None,
        max_length=100,
        description="ID de venta asignado por la base de datos del equipo (opcional).",
    )
    generate_image: bool = Field(
        default=True,
        description="Solicitar a pey la imagen PNG del QR en base64 además del qrString.",
    )
    bank_account_id: str | None = Field(
        default=None,
        description="ULID opcional de cuenta bancaria en pey (por defecto usa la configurada).",
    )
    items: list[SaleItem] = Field(
        default_factory=list,
        description="Desglose opcional de productos vendidos para descontar inventario al pagarse.",
    )
    metadata: dict[str, Any] = Field(
        default_factory=dict,
        description="Metadatos adicionales opcionales ligados al cobro.",
    )

    @field_validator("concept")
    @classmethod
    def _clean_concept(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("El concepto no puede estar vacío.")
        return cleaned

    @field_validator("expiration_seconds")
    @classmethod
    def _validate_expiration(cls, value: int) -> int:
        if value != 0 and value < MIN_NONZERO_EXPIRATION_SECONDS:
            raise ValueError(
                f"expiration_seconds debe ser 0 o al menos {MIN_NONZERO_EXPIRATION_SECONDS} segundos."
            )
        return value

    @field_validator("num_ref")
    @classmethod
    def _validate_num_ref(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not NUM_REF_PATTERN.match(cleaned):
            raise ValueError("num_ref debe contener entre 1 y 7 dígitos numéricos.")
        return cleaned

    @model_validator(mode="after")
    def _resolve_and_validate_amount(self) -> CreateCodiPaymentRequest:
        if self.items:
            items_total = quantize_mxn(sum((item.subtotal for item in self.items), Decimal("0.00")))
            if items_total <= Decimal("0.00") or items_total > CODI_FAST_PAYMENT_MAX_MXN:
                raise ValueError(
                    f"El total calculado de los productos ({items_total} MXN) debe estar "
                    f"entre 0.01 y {CODI_FAST_PAYMENT_MAX_MXN} MXN."
                )
            if self.amount is None:
                self.amount = items_total
            else:
                self.amount = quantize_mxn(self.amount)
                if self.amount != items_total:
                    raise ValueError(
                        f"El monto ({self.amount}) no coincide con la suma de los items ({items_total})."
                    )
        else:
            if self.amount is None:
                raise ValueError("Debes enviar 'amount' o al menos un elemento en 'items'.")
            self.amount = quantize_mxn(self.amount)
        return self


class PaymentRecord(BaseModel):
    """Estado completo de un cobro CoDi gestionado por Ambulante."""

    payment_id: str
    sale_id: str
    codi_qr_id: str
    num_ref: str
    amount: Decimal
    currency: str = "MXN"
    concept: str
    status: PaymentStatus
    qr_string: str | None = None
    qr_image: str | None = None
    qr_image_data_url: str | None = None
    bank_account_id: str | None = None
    items: list[SaleItem] = Field(default_factory=list)
    metadata: dict[str, Any] = Field(default_factory=dict)
    transaction_id: str | None = None
    webhook_id: str | None = None
    created_at: datetime
    expires_at: datetime | None = None
    paid_at: datetime | None = None


class WebhookAckResponse(BaseModel):
    """Respuesta estructurada del endpoint receptor de webhooks de pey."""

    received: bool = True
    status: str
    event_type: str | None = None
    payment_id: str | None = None
    transaction_id: str | None = None


class HealthResponse(BaseModel):
    status: str = "ok"
    pey_base_url: str
    pey_api_key_configured: bool
    pey_webhook_secret_configured: bool
    database_backend: str = "sqlite"
    database_connected: bool = True
