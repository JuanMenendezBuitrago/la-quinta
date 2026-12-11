#!/usr/bin/env bash
# Copia la base de datos de produccion al entorno local (Docker) sin que lo local pueda tocar
# nada real despues:
#   1. Si el .env local tiene SMTP o Google Sheets configurados (el local usa la MISMA hoja que
#      produccion), los desactiva (comentandolos, con copia del .env) o se para.
#   2. Copia de seguridad de las dos bases en backups/ (fuera de git).
#   3. Restaura la de produccion en local, con la API local parada.
#   4. Da por enviadas las filas que la copia tenga pendientes para la hoja (si no, las
#      reenviaria) y las anonimizaciones pendientes.
#   5. Con --fotos, copia tambien las fotos y videos subidos (volumen de uploads).
#
# Uso: ./prod-to-local.sh [--fotos] [--si]     (o: make prod-to-local [FOTOS=1] [SI=1])
#   --fotos  copia tambien /app/uploads de produccion (se añade a lo local, no borra nada)
#   --si     no pide confirmaciones (desactiva SMTP/Sheets en .env sin preguntar)
#
# Deshacer: make restore-local F=backups/local-<fecha>.archive.gz (el script dice cual).
set -euo pipefail
cd "$(dirname "$0")"

HOST=laquinta-vps
DIR=/opt/laquinta
DB=laquinta
STAMP=$(date +%Y%m%d-%H%M%S)
PROD_DUMP=backups/prod-$STAMP.archive.gz
LOCAL_DUMP=backups/local-$STAMP.archive.gz

SI=${SI:-0}
FOTOS=0
for arg in "$@"; do
  case "$arg" in
    --fotos) FOTOS=1 ;;
    --si) SI=1 ;;
    *) echo "Opción desconocida: $arg (usa --fotos y/o --si)" >&2; exit 1 ;;
  esac
done

confirm() {
  [ "$SI" = 1 ] && return 0
  local r
  read -r -p "$1 [s/N] " r
  [ "$r" = s ] || [ "$r" = S ]
}

# --- 1. Que lo local no pueda enviar correos ni escribir en la hoja de produccion ----------

RISKY_VARS=(SMTP_URL GOOGLE_SHEETS_SPREADSHEET_ID GOOGLE_SERVICE_ACCOUNT_EMAIL GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY)

# Docker Compose tambien las toma del entorno de la shell: ahi no se pueden desactivar desde aqui.
for var in "${RISKY_VARS[@]}"; do
  if [ -n "${!var:-}" ]; then
    echo "La variable $var está definida en tu shell y Docker Compose la usaría." >&2
    echo "Quítala (unset $var) y vuelve a lanzar el script." >&2
    exit 1
  fi
done

active=()
if [ -f .env ]; then
  for var in "${RISKY_VARS[@]}"; do
    grep -qE "^${var}=.+" .env && active+=("$var")
  done
fi

if [ ${#active[@]} -gt 0 ]; then
  echo "El .env local tiene activos: ${active[*]}"
  echo "Con datos de producción, la API local mandaría correos a clientes reales y escribiría"
  echo "(o anonimizaría filas) en la hoja de Google Sheets de producción."
  if ! confirm "¿Los desactivo en .env? (se guarda una copia en .env.antes-prod-$STAMP)"; then
    echo "Cancelado: no se ha tocado nada." >&2
    exit 1
  fi
  cp .env ".env.antes-prod-$STAMP"
  for var in "${active[@]}"; do
    sed -i "s|^${var}=|# [prod-to-local $STAMP] ${var}=|" .env
  done
  echo "Desactivados en .env (copia: .env.antes-prod-$STAMP)."
fi

# --- 2. Confirmacion y copias de seguridad -------------------------------------------------

confirm "Esto reemplaza la base local '$DB' con la de producción. ¿Seguir?" || { echo "Cancelado." >&2; exit 1; }

mkdir -p backups
echo "Descargando la base de producción…"
ssh "$HOST" "cd $DIR && sudo docker compose -p laquinta exec -T mongo mongodump --db $DB --archive --gzip --quiet" > "$PROD_DUMP"
gzip -t "$PROD_DUMP" || { echo "La copia de producción está dañada ($PROD_DUMP): no se restaura nada." >&2; exit 1; }
[ -s "$PROD_DUMP" ] || { echo "La copia de producción está vacía: no se restaura nada." >&2; exit 1; }

echo "Copia de seguridad de la base local…"
docker compose exec -T mongo mongodump --db "$DB" --archive --gzip --quiet > "$LOCAL_DUMP"

# --- 3. Fotos (opcional), con la API local todavia en marcha -------------------------------

if [ "$FOTOS" = 1 ]; then
  echo "Copiando fotos y vídeos subidos…"
  ssh "$HOST" "cd $DIR && sudo docker compose -p laquinta exec -T api tar czf - -C /app/uploads ." \
    | docker compose exec -T api tar xzf - -C /app/uploads
fi

# --- 4. Restaurar con la API parada (nada procesa colas a medias) --------------------------

docker compose stop api
# Si algo falla de aqui en adelante, la API se vuelve a levantar igualmente.
trap 'docker compose up -d api >/dev/null 2>&1 || true' EXIT

echo "Restaurando la base de producción en local…"
docker compose exec -T mongo mongorestore --drop --archive --gzip --quiet < "$PROD_DUMP"

# --- 5. Colas de la hoja: lo pendiente en produccion lo enviara produccion -----------------

docker compose exec -T mongo mongosh "$DB" --quiet --eval '
  const now = new Date();
  const rows = db.sheetsexports.updateMany({ status: "PENDIENTE" }, { $set: { status: "EXPORTADO", exportedAt: now } });
  const anon = db.sheetsanonymizations.updateMany({ status: "PENDIENTE" }, { $set: { status: "EXPORTADO", doneAt: now } });
  print(`Cola de la hoja neutralizada: ${rows.modifiedCount} filas y ${anon.modifiedCount} anonimizaciones pendientes dadas por hechas.`);
'

# Recrea la API: asi toma el .env sin SMTP ni Sheets.
trap - EXIT
docker compose up -d api

cat <<EOF

Listo: la base local es una copia de producción.
  - Copia de producción: $PROD_DUMP
  - Base local anterior: $LOCAL_DUMP  (deshacer: make restore-local F=$LOCAL_DUMP)
  - Las sesiones abiertas en local ya no valen: entra con las cuentas de producción.
EOF
if [ ${#active[@]} -gt 0 ]; then
  echo "  - SMTP/Sheets siguen desactivados en .env. No los reactives mientras la base local tenga datos de producción."
fi
if [ "$FOTOS" = 0 ]; then
  echo "  - Las fotos no se han copiado (saldrá la inicial del producto): usa --fotos / FOTOS=1 para traerlas."
fi
