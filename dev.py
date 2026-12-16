"""Herramientas locales de Ambulante. Ejecutar desde la raíz con Python 3."""

import argparse
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parent


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT, text=True).strip()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("accion", choices=["iniciar", "validar", "novedades", "actualizar"])
    accion = parser.parse_args().accion
    if accion == "iniciar":
        print("http://127.0.0.1:8080/  |  API de producción por defecto. Ctrl+C para salir.", flush=True)
        subprocess.run([sys.executable, "-m", "http.server", "8080", "--bind", "127.0.0.1",
                        "--directory", "frontend"], cwd=ROOT, check=True)
    elif accion == "validar":
        archivos = sorted((ROOT / "frontend").rglob("*.js"))
        if not archivos:
            sys.exit("No se encontraron archivos JavaScript.")
        for archivo in archivos:
            resultado = subprocess.run(["node", "--input-type=module", "--check"],
                                       input=archivo.read_bytes())
            if resultado.returncode:
                sys.exit(f"Error al validar {archivo.relative_to(ROOT)}")
        print(f"Sintaxis correcta en {len(archivos)} archivos JavaScript.")
    else:
        git("fetch", "origin")
        print(git("status", "--short", "--branch"))
        print(git("log", "--oneline", "HEAD..origin/main") or "Sin commits pendientes de origin/main.")
        if accion == "actualizar":
            if git("branch", "--show-current") != "main" or git("status", "--porcelain"):
                sys.exit("Actualización detenida. Se requiere main sin cambios locales.")
            print(git("merge", "--ff-only", "origin/main"))


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
    except (OSError, subprocess.CalledProcessError) as error:
        sys.exit(str(error))
