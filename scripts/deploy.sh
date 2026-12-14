#!/usr/bin/env bash
# Runs on the Azure VM: backs up SQLite, pulls main, installs, migrates, builds, reloads PM2.
set -euo pipefail
cd "$(dirname "$0")/.."

mkdir -p data/backups data/cv

if [ -f data/scout.db ]; then
  BACKUP_FILE="data/backups/scout-$(date +%Y%m%d-%H%M%S).db"
  cp data/scout.db "$BACKUP_FILE"
  echo "Backed up SQLite DB to $BACKUP_FILE"
fi

git fetch origin main
git reset --hard origin/main
npm ci
npx prisma generate
npx prisma migrate deploy
npm run build
pm2 startOrReload ecosystem.config.cjs --update-env
pm2 save
echo "Deployed applyjobs $(git rev-parse --short HEAD)"
