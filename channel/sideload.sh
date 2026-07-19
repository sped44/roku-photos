#!/usr/bin/env bash
# Package and optionally sideload the Roku channel.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
OUT="${ROOT}/roku-photos.zip"

# Load ROKU_* from backend/.env (or channel/.env) if present.
for env_file in "${ROOT}/../backend/.env" "${ROOT}/.env"; do
  if [[ -f "$env_file" ]]; then
    set -a
    # shellcheck disable=SC1090
    source "$env_file"
    set +a
    break
  fi
done

rm -f "$OUT"
(
  cd "$ROOT"
  zip -9 -r "$OUT" manifest source components images \
    -x "*.DS_Store" -x "*/.git/*" -x "roku-photos.zip" -x "sideload.sh"
)

echo "Built $OUT"

if [[ "${1:-}" == "install" ]]; then
  if [[ -z "${ROKU_IP:-}" ]]; then
    echo "Set ROKU_IP in backend/.env (or export it)" >&2
    exit 1
  fi
  if [[ -z "${ROKU_PASS:-}" ]]; then
    echo "Set ROKU_PASS in backend/.env (or export it)" >&2
    echo "This is the password you set when enabling developer mode — not your Roku account password." >&2
    exit 1
  fi
  ROKU_USER="${ROKU_USER:-rokudev}"

  # Roku's web installer requires HTTP Digest auth (basic auth silently fails).
  response="$(
    curl -sS --digest --user "${ROKU_USER}:${ROKU_PASS}" \
      --form "mysubmit=Install" \
      --form "archive=@${OUT};type=application/zip" \
      "http://${ROKU_IP}/plugin_install"
  )"

  echo "$response" | tr '\n' ' ' | sed 's/<[^>]*>//g' | sed 's/  */ /g' | fold -s -w 100
  echo

  if echo "$response" | grep -qiE 'Failed to install|Unauthorized|401|Invalid|password'; then
    echo "Sideload failed. Check ROKU_IP / ROKU_PASS (developer-mode password)." >&2
    exit 1
  fi
  if ! echo "$response" | grep -qiE 'Application Received|Install Success|Replace|Successful'; then
    echo "Sideload response did not look successful. Open http://${ROKU_IP} and check developer mode." >&2
    exit 1
  fi

  echo "Sideloaded to ${ROKU_IP}"
fi
