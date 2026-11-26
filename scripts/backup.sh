#!/bin/sh
# Backup diário do banco (rodar no host Linux/WSL via cron ou pelo Agendador de Tarefas do Windows).
#   ./scripts/backup.sh            -> backups/selletiva_AAAAMMDD_HHMM.dump (mantém 30 dias)
# Restaurar: docker compose exec -T db pg_restore -U selletiva -d selletiva_chamados --clean < arquivo.dump
set -eu
cd "$(dirname "$0")/.."
mkdir -p backups
STAMP=$(date +%Y%m%d_%H%M)
docker compose --env-file .env.production exec -T db \
  sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "backups/selletiva_${STAMP}.dump"
find backups -name 'selletiva_*.dump' -mtime +30 -delete
echo "Backup gerado: backups/selletiva_${STAMP}.dump"
