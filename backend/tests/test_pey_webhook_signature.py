"""Pruebas de verificación criptográfica Standard Webhooks en pey.py."""

from __future__ import annotations

import base64
import json

import pytest

from app.pey import (
    PeyConfigError,
    WebhookVerificationError,
    compute_webhook_signature,
    verify_pey_webhook,
)

RAW_SECRET_B64 = base64.b64encode(b"ambulante-super-secret-key-32byt").decode("ascii")
WHSEC_SECRET = f"whsec_{RAW_SECRET_B64}"


def _sample_body() -> bytes:
    return json.dumps(
        {
            "amount": 0.01,
            "apiKeyId": "01M3QMMR6X9CBVDY1SF3G8QBJW",
            "codiQrId": "01HXYZQR1234567890ABCDEFGH",
            "concept": "Prueba Ambulante",
            "datePaid": 1790724818,
            "numRef": "1234567",
            "transactionId": "01HXYZTXN1234567890RSTUVWX",
            "type": "codi.qr.payment_received",
        },
        separators=(",", ":"),
    ).encode("utf-8")


def test_verify_valid_signature_with_whsec_prefix() -> None:
    body = _sample_body()
    now = 1_790_725_000
    webhook_id = "msg_01TESTVALID"
    sig = compute_webhook_signature(WHSEC_SECRET, webhook_id, now, body)

    verified = verify_pey_webhook(
        raw_body=body,
        headers={
            "Webhook-Id": webhook_id,
            "Webhook-Timestamp": str(now),
            "Webhook-Signature": sig,
        },
        secret=WHSEC_SECRET,
        now_timestamp=now + 10,
    )

    assert verified.webhook_id == webhook_id
    assert verified.timestamp == now
    assert verified.payload["type"] == "codi.qr.payment_received"
    assert verified.payload["codiQrId"] == "01HXYZQR1234567890ABCDEFGH"


def test_verify_valid_signature_without_whsec_prefix() -> None:
    body = _sample_body()
    now = 1_790_725_000
    sig = compute_webhook_signature(RAW_SECRET_B64, "msg_raw", now, body)

    verified = verify_pey_webhook(
        raw_body=body,
        headers={
            "webhook-id": "msg_raw",
            "webhook-timestamp": str(now),
            "webhook-signature": sig,
        },
        secret=RAW_SECRET_B64,
        now_timestamp=now,
    )
    assert verified.webhook_id == "msg_raw"


def test_verify_accepts_multiple_rotated_signatures() -> None:
    body = _sample_body()
    now = 1_790_725_000
    valid_sig = compute_webhook_signature(WHSEC_SECRET, "msg_rot", now, body)
    combined = f"v1,AAAAinvalidOldKeySignature==== {valid_sig}"

    verified = verify_pey_webhook(
        raw_body=body,
        headers={
            "webhook-id": "msg_rot",
            "webhook-timestamp": str(now),
            "webhook-signature": combined,
        },
        secret=WHSEC_SECRET,
        now_timestamp=now,
    )
    assert verified.webhook_id == "msg_rot"


def test_rejects_tampered_body() -> None:
    body = _sample_body()
    now = 1_790_725_000
    sig = compute_webhook_signature(WHSEC_SECRET, "msg_tamper", now, body)
    tampered = body.replace(b"0.01", b"9999")

    with pytest.raises(WebhookVerificationError, match="inválida"):
        verify_pey_webhook(
            raw_body=tampered,
            headers={
                "webhook-id": "msg_tamper",
                "webhook-timestamp": str(now),
                "webhook-signature": sig,
            },
            secret=WHSEC_SECRET,
            now_timestamp=now,
        )


def test_rejects_stale_timestamp_over_5_minutes() -> None:
    body = _sample_body()
    ts = 1_790_725_000
    sig = compute_webhook_signature(WHSEC_SECRET, "msg_old", ts, body)

    with pytest.raises(WebhookVerificationError, match="anti-replay"):
        verify_pey_webhook(
            raw_body=body,
            headers={
                "webhook-id": "msg_old",
                "webhook-timestamp": str(ts),
                "webhook-signature": sig,
            },
            secret=WHSEC_SECRET,
            tolerance_seconds=300,
            now_timestamp=ts + 301,
        )


def test_rejects_future_timestamp_over_5_minutes() -> None:
    body = _sample_body()
    ts = 1_790_725_500
    sig = compute_webhook_signature(WHSEC_SECRET, "msg_future", ts, body)

    with pytest.raises(WebhookVerificationError, match="anti-replay"):
        verify_pey_webhook(
            raw_body=body,
            headers={
                "webhook-id": "msg_future",
                "webhook-timestamp": str(ts),
                "webhook-signature": sig,
            },
            secret=WHSEC_SECRET,
            tolerance_seconds=300,
            now_timestamp=ts - 301,
        )


def test_rejects_missing_headers() -> None:
    with pytest.raises(WebhookVerificationError, match="encabezados"):
        verify_pey_webhook(
            raw_body=_sample_body(),
            headers={"webhook-id": "msg_missing"},
            secret=WHSEC_SECRET,
            now_timestamp=1_790_725_000,
        )


def test_rejects_empty_secret() -> None:
    with pytest.raises(PeyConfigError):
        verify_pey_webhook(
            raw_body=_sample_body(),
            headers={
                "webhook-id": "msg_1",
                "webhook-timestamp": "1790725000",
                "webhook-signature": "v1,abc",
            },
            secret="",
            now_timestamp=1_790_725_000,
        )
