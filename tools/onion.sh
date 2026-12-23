#!/bin/sh
# Publica docs/ como servicio onion temporal.
#
# No hay cuenta, DNS ni proxy intermedio: Tor crea una dirección .onion y el
# servidor estático solo escucha en localhost. Al cerrar, la dirección deja de
# responder (la clave se conserva fuera del árbol del repositorio por defecto,
# o en .onion/ si ya existía una clave previa).
set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
DEFAULT_STATE="${XDG_STATE_HOME:-$HOME/.local/state}/desbloqueo-prensa-onion"
if [ -n "${ONION_DIR:-}" ]; then
  DIR="$ONION_DIR"
elif [ -f "$ROOT/.onion/hs/hs_ed25519_secret_key" ]; then
  DIR="$ROOT/.onion"
else
  DIR="$DEFAULT_STATE"
fi
PORT=${PORT:-8080}

mkdir -p "$DIR/data" "$DIR/hs"
chmod 700 "$DIR" "$DIR/hs"

cat > "$DIR/torrc" <<EOF
SocksPort 0
DataDirectory $DIR/data
HiddenServiceDir $DIR/hs
HiddenServicePort 80 127.0.0.1:$PORT
Log notice file $DIR/tor.log
EOF

python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$ROOT/docs" >/dev/null 2>&1 &
SERVER=$!
TOR_PID=
cleanup() {
  [ -n "$TOR_PID" ] && kill "$TOR_PID" 2>/dev/null || true
  kill "$SERVER" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

tor -f "$DIR/torrc" >/dev/null 2>&1 &
TOR_PID=$!

i=0
while [ ! -s "$DIR/hs/hostname" ] && [ "$i" -lt 120 ]; do
  sleep 1
  i=$((i + 1))
done

if [ ! -s "$DIR/hs/hostname" ]; then
  echo "Tor no publicó el servicio. Revisa $DIR/tor.log" >&2
  exit 1
fi

echo "Servicio onion: http://$(cat "$DIR/hs/hostname")/"
echo "Pulsa Ctrl+C para parar."
wait "$TOR_PID"
