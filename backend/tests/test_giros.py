"""Integración optativa. TEST_PG_URL debe apuntar a una base local de pruebas."""
import os
from pathlib import Path
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.db import Database
from app.routers import auth, business, catalog


@pytest.fixture(scope="module")
def db():
    url = os.getenv("TEST_PG_URL")
    if not url:
        pytest.skip("Se requiere TEST_PG_URL con PostgreSQL de pruebas")
    database = Database(url)
    try:
        database.ensure_initialized()
        yield database
    finally:
        database.close()


def test_seed_history_and_inactive(db):
    migration = (Path(__file__).parents[1] / "app/sql/001_giros.sql").read_text("utf8")
    with db.connection() as conn, conn.transaction(force_rollback=True):
        before = conn.execute("SELECT id, giro FROM comercios ORDER BY id").fetchall()
        assert before
        for text in ["Ropa", "Oficio artesanal", "Z" * 120]:
            conn.execute("UPDATE comercios SET giro=%s, id_giro=NULL, otro_giro=NULL WHERE id=%s",
                         (text, before[0]["id"]))
            with conn.transaction():
                conn.execute(migration)
            row = conn.execute("SELECT * FROM comercios WHERE id=%s", (before[0]["id"],)).fetchone()
            assert row["giro"] == text
            assert row["otro_giro"] == (text if text == "Oficio artesanal" else None)
            assert (row["id_giro"] is None) == (len(text) > 100)
        assert conn.execute("SELECT count(*) AS n FROM giros_negocio").fetchone()["n"] == 61
        assert conn.execute("SELECT count(*) AS n FROM categorias_giro").fetchone()["n"] == 9
        payload = auth.RegisterRequest(nombre="A", apellido_paterno="B", nombre_comercial="C",
                                       correo="test@example.test", password="Ejemplo1!")
        for table, column in [("giros_negocio", "id_giro"), ("categorias_giro", "id_categoria")]:
            row = conn.execute("SELECT * FROM giros_negocio WHERE nombre='Ropa'").fetchone()
            payload.id_giro = row["id_giro"]
            with conn.transaction(force_rollback=True):
                conn.execute(f"UPDATE {table} SET activo=false WHERE {column}=%s", (row[column],))
                with pytest.raises(auth.HTTPException) as exc:
                    auth.resolve_giro(conn.cursor(), payload)
                assert exc.value.status_code == 422


def test_catalog_and_registration(db):
    app = FastAPI()
    app.state.db = db
    app.include_router(auth.router)
    app.include_router(catalog.router)
    app.include_router(business.router)
    client = TestClient(app, client=("127.0.0.1", 5050))
    rows = client.get("/api/giros").json()
    assert len(rows) == 61 and rows[-1]["es_otro"]
    other = rows[-1]["id_giro"]
    coffee = next(r["id_giro"] for r in rows if r["nombre"] == "Café y té")
    base = dict(nombre="Ana", apellido_paterno="Test", nombre_comercial="Tienda",
                correo=f"{uuid4()}@example.test", password="Ejemplo1!")
    for extra, message in [
        ({}, "Selecciona el giro de tu negocio"),
        ({"id_giro": 9999999}, "Selecciona el giro de tu negocio"),
        ({"id_giro": other, "otro_giro": "  "}, "Especifica el giro de tu negocio"),
        ({"id_giro": other, "otro_giro": "x"*101}, "El giro del negocio no puede superar los 100 caracteres"),
    ]:
        response = client.post("/api/auth/register", json={**base, **extra})
        assert response.status_code == 422 and response.json()["detail"] == message
    for code, expected, custom in [(coffee, "Café y té", None), (other, "Cerámica", "Cerámica")]:
        data = dict(base, correo=f"{uuid4()}@example.test", id_giro=code, otro_giro="  Cerámica  ")
        response = client.post("/api/auth/register", json=data)
        assert response.status_code == 201
        with db.connection() as conn:
            row = conn.execute("SELECT id_giro, giro, otro_giro FROM comercios WHERE correo_contacto=%s",
                               (data["correo"],)).fetchone()
        assert row == {"id_giro": code, "giro": expected, "otro_giro": custom}

    headers = {"Authorization": "Bearer " + response.json()["token"]}
    for text, code, custom in [("Café y té", coffee, None), ("Taller", other, "Taller"),
                               ("Z" * 120, None, None)]:
        updated = client.put("/api/business/profile", headers=headers, json={"giro": text})
        assert updated.status_code == 200
        profile = updated.json()["business"]
        assert (profile["giro"], profile["id_giro"], profile["otro_giro"]) == (text, code, custom)
