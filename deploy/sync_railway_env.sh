#!/usr/bin/env bash
# Sincroniza variables desde backend/.env hacia el servicio vinculado en Railway
# sin imprimir valores secretos en la terminal ni exponerlos en argumentos de proceso.
#
# Uso:
#   ./deploy/sync_railway_env.sh [ruta_env] [nombre_servicio_railway]

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
ENV_FILE="${1:-${REPO_ROOT}/backend/.env}"
SERVICE_NAME="${2:-}"

if ! command -v railway >/dev/null 2>&1; then
  echo "Error: Railway CLI no está instalado." >&2
  exit 1
fi

if [[ ! -f "${ENV_FILE}" ]]; then
  echo "Error: No existe ${ENV_FILE}" >&2
  exit 1
fi

SERVICE_ARGS=()
if [[ -n "${SERVICE_NAME}" ]]; then
  SERVICE_ARGS=(--service "${SERVICE_NAME}")
fi

echo "Sincronizando variables desde ${ENV_FILE} hacia Railway..."

synced=0
skipped=0

while IFS= read -r line || [[ -n "${line}" ]]; do
  # Ignorar comentarios y líneas vacías
  [[ -z "${line}" || "${line}" =~ ^[[:space:]]*# ]] && continue
  [[ "${line}" != *=* ]] && continue

  key="${line%%=*}"
  val="${line#*=}"

  # Quitar espacios alrededor de la clave
  key="$(printf '%s' "${key}" | xargs)"
  # Quitar comillas envolventes simples o dobles si las hubiera
  val="${val%$'\r'}"
  if [[ "${val}" =~ ^\".*\"$ || "${val}" =~ ^\'.*\'$ ]]; then
    val="${val:1:${#val}-2}"
  fi

  if [[ -z "${key}" || -z "${val}" ]]; then
    skipped=$((skipped + 1))
    continue
  fi

  printf '%s' "${val}" | railway variable set "${key}" --stdin --skip-deploys "${SERVICE_ARGS[@]}" >/dev/null
  echo "  [OK] ${key}"
  synced=$((synced + 1))
done < "${ENV_FILE}"

echo "Listo: ${synced} variables sincronizadas, ${skipped} vacías omitidas."
