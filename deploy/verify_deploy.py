#!/usr/bin/env python3
"""Smoke test post-despliegue para Ambulante Backend (Railway / local).

Uso:
    uv run --project backend python deploy/verify_deploy.py https://TU-APP.up.railway.app
    uv run --project backend python deploy/verify_deploy.py https://TU-APP.up.railway.app --create-test-qr
"""

from __future__ import annotations

import argparse
import sys
import httpx


def check(name: str, ok: bool, detail: str) -> bool:
    icon = "PASS" if ok else "FAIL"
    print(f"[{icon}] {name}: {detail}")
    return ok


def main() -> int:
    parser = argparse.ArgumentParser(description="Verifica un despliegue de Ambulante Backend.")
    parser.add_argument("base_url", help="URL pública del backend (ej. https://ambulante-api.up.railway.app)")
    parser.add_argument(
        "--origin",
        default="https://amboolante.vercel.app",
        help="Origen de frontend a probar en CORS preflight",
    )
    parser.add_argument(
        "--create-test-qr",
        action="store_true",
        help="Crea un cobro CoDi real de $0.01 MXN en pey para validar la API key en producción",
    )
    parser.add_argument("--timeout", type=float, default=15.0)
    args = parser.parse_args()

    base = args.base_url.rstrip("/")
    all_ok = True

    with httpx.Client(timeout=args.timeout, follow_redirects=True) as client:
        # 1. Root endpoint
        try:
            r = client.get(f"{base}/")
            all_ok &= check("GET /", r.status_code == 200, f"HTTP {r.status_code} {r.text[:120]}")
        except Exception as exc:
            all_ok &= check("GET /", False, str(exc))
            return 1

        # 2. Healthcheck & pey config
        r = client.get(f"{base}/health")
        if r.status_code == 200:
            data = r.json()
            ok_health = (
                data.get("status") == "ok"
                and data.get("pey_api_key_configured") is True
                and data.get("pey_webhook_secret_configured") is True
            )
            all_ok &= check(
                "GET /health",
                ok_health,
                (
                    f"status={data.get('status')}, "
                    f"api_key={data.get('pey_api_key_configured')}, "
                    f"webhook_secret={data.get('pey_webhook_secret_configured')}, "
                    f"pey_base_url={data.get('pey_base_url')}"
                ),
            )
        else:
            all_ok &= check("GET /health", False, f"HTTP {r.status_code}")

        # 3. CORS preflight for Vercel frontend
        r = client.options(
            f"{base}/api/payments/codi",
            headers={
                "Origin": args.origin,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "content-type",
            },
        )
        acao = r.headers.get("access-control-allow-origin", "")
        cors_ok = r.status_code in (200, 204) and acao in ("*", args.origin)
        all_ok &= check(
            "CORS preflight",
            cors_ok,
            f"HTTP {r.status_code}, allow-origin={acao!r} (probado con {args.origin})",
        )

        # 4. Webhook signature enforcement (must reject unsigned request with 401)
        r = client.post(
            f"{base}/api/webhooks/pey",
            content=b'{"type":"codi.payment.completed"}',
            headers={"Content-Type": "application/json"},
        )
        all_ok &= check(
            "POST /api/webhooks/pey (sin firma -> 401)",
            r.status_code == 401,
            f"HTTP {r.status_code}",
        )

        # 5. List payments (store check)
        r = client.get(f"{base}/api/payments?limit=5")
        store_ok = r.status_code == 200 and isinstance(r.json(), list)
        all_ok &= check(
            "GET /api/payments",
            store_ok,
            f"HTTP {r.status_code}, registros={len(r.json()) if store_ok else 'error'}",
        )

        # 6. Optional live $0.01 MXN QR test
        if args.create_test_qr:
            r = client.post(
                f"{base}/api/payments/codi",
                json={
                    "amount": "0.01",
                    "concept": "Smoke test deploy Ambulante",
                    "items": [
                        {
                            "product_id": "prod_smoke_test",
                            "name": "Prueba deploy",
                            "quantity": 1,
                            "unit_price": "0.01",
                        }
                    ],
                },
            )
            if r.status_code == 201:
                pay = r.json()
                qr_ok = bool(pay.get("codi_qr_id") and pay.get("qr_image_data_url"))
                all_ok &= check(
                    "POST /api/payments/codi ($0.01 MXN)",
                    qr_ok,
                    f"payment_id={pay.get('payment_id')}, codi_qr_id={pay.get('codi_qr_id')}, status={pay.get('status')}",
                )
            else:
                all_ok &= check(
                    "POST /api/payments/codi ($0.01 MXN)",
                    False,
                    f"HTTP {r.status_code}: {r.text[:200]}",
                )

    print("\nResultado:", "OK — despliegue listo." if all_ok else "ERROR — revisar fallos arriba.")
    return 0 if all_ok else 1


if __name__ == "__main__":
    sys.exit(main())
