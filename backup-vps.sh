#!/usr/bin/env bash
# Copia de seguridad diaria de producción, en el propio VPS (lo lanza /etc/cron.d/laquinta-backup;
# deploy.sh lo deja en /opt/laquinta). Guarda en /var/backups/laquinta:
#   mongo-<fecha>.archive.gz    la base de datos entera (mongodump)
#   uploads-<fecha>.tar.gz      fotos, vídeos, recibos y archivos subidos (volumen api-uploads)
# y borra las de más de KEEP_DAYS días. Desde tu ordenador, `make backup-pull` se trae una copia
# (fuera del servidor). Se puede lanzar a mano: /opt/laquinta/backup-vps.sh
set -euo pipefail

DEST=/var/backups/laquinta
KEEP_DAYS=${KEEP_DAYS:-14}
STAMP=$(date -u +%Y%m%d-%H%M)
DB=${DB:-laquinta}

umask 077
mkdir -p "$DEST"

# Se escribe primero con .part: una copia cortada a medias no se confunde con una buena.
docker exec laquinta-mongo-1 mongodump --db "$DB" --archive --gzip --quiet > "$DEST/mongo-$STAMP.archive.gz.part"
mv "$DEST/mongo-$STAMP.archive.gz.part" "$DEST/mongo-$STAMP.archive.gz"

docker exec laquinta-api-1 tar czf - -C /app uploads > "$DEST/uploads-$STAMP.tar.gz.part"
mv "$DEST/uploads-$STAMP.tar.gz.part" "$DEST/uploads-$STAMP.tar.gz"

# Comprobacion basica: que los dos se pueden leer enteros.
gzip -t "$DEST/mongo-$STAMP.archive.gz"
tar tzf "$DEST/uploads-$STAMP.tar.gz" > /dev/null

find "$DEST" -maxdepth 1 -type f \( -name 'mongo-*' -o -name 'uploads-*' \) -mtime +"$KEEP_DAYS" -delete
find "$DEST" -maxdepth 1 -type f -name '*.part' -mmin +120 -delete

echo "$(date -u +%FT%TZ) ok mongo-$STAMP ($(du -h "$DEST/mongo-$STAMP.archive.gz" | cut -f1)) uploads-$STAMP ($(du -h "$DEST/uploads-$STAMP.tar.gz" | cut -f1))"
