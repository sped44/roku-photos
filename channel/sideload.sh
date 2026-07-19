#!/usr/bin/env bash
# Package and optionally sideload the Roku channel.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
OUT="${ROOT}/roku-photos.zip"

rm -f "$OUT"
(
  cd "$ROOT"
  zip -9 -r "$OUT" manifest source components images \
    -x "*.DS_Store" -x "*/.git/*" -x "roku-photos.zip" -x "sideload.sh"
)

echo "Built $OUT"

if [[ "${1:-}" == "install" ]]; then
  if [[ -z "${ROKU_IP:-}" ]]; then
    echo "Set ROKU_IP to your Roku IP address" >&2
    exit 1
  fi
  if [[ -z "${ROKU_PASS:-}" ]]; then
    echo "Set ROKU_PASS to your Roku developer password" >&2
    exit 1
  fi
  ROKU_USER="${ROKU_USER:-rokudev}"
  curl -sS --user "${ROKU_USER}:${ROKU_PASS}" \
    --form "mysubmit=Install" \
    --form "archive=@${OUT}" \
    "http://${ROKU_IP}/plugin_install"
  echo
  echo "Sideloaded to ${ROKU_IP}"
fi
