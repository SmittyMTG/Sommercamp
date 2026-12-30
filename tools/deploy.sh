#!/bin/bash
# Bringt den letzten Commit live: testen, pushen, Datenbank sichern, Server aktualisieren, prüfen.
# Die Server-Adressen stehen in .deploy.env (nicht im Repo, siehe docs/ENTWICKLUNG.md).
set -e
cd "$(dirname "$0")/.."
[ -f .deploy.env ] || { echo "Es fehlt .deploy.env, siehe docs/ENTWICKLUNG.md"; exit 1; }
source .deploy.env
[ "$(git branch --show-current)" = main ] || { echo "Nur main geht live"; exit 1; }
[ -z "$(git status --porcelain)" ] || { echo "Erst committen:"; git status --short; exit 1; }
# Erst holen, dann testen: So ist geprüft, was wirklich live geht. Kommt während der Tests
# noch etwas dazu, lehnt GitHub den Push ab und nichts geht live.
git pull -q --rebase origin main
tools/test.sh
git push -q origin main
WANT=$(git rev-parse --short HEAD)
ssh -o BatchMode=yes "$DEPLOY_HOST" "pct exec $DEPLOY_CT -- bash -s" <<R
set -e
cd $DEPLOY_DIR; mkdir -p /root/backups
venv/bin/python -c "import sqlite3,time;s=sqlite3.connect('users.db');d=sqlite3.connect('/root/backups/users-'+time.strftime('%m%d-%H%M%S')+'.db');s.backup(d);print('Sicherung ok')"
ls -t /root/backups/users-[0-9]*.db | tail -n +16 | xargs -r rm
A=\$(md5sum < requirements.txt)
su $DEPLOY_USER -c 'git pull --ff-only -q origin main'
[ "\$A" = "\$(md5sum < requirements.txt)" ] || su $DEPLOY_USER -c 'venv/bin/pip install -q --disable-pip-version-check -r requirements.txt'
systemctl restart webapp; sleep 3
echo "Dienst: \$(systemctl is-active webapp), Stand: \$(su $DEPLOY_USER -c 'git rev-parse --short HEAD')"
venv/bin/python -c "import sqlite3;print('Nutzer:',sqlite3.connect('users.db').execute('select count(*) from users').fetchone()[0])"
journalctl -u webapp --since '-5 sec' --no-pager -o cat | grep -E 'Traceback|Error' || echo "Log sauber"
R
echo "Soll-Stand: $WANT"
curl -s -m 20 --retry 3 --retry-all-errors -o /dev/null -w "Adresse: %{http_code}\n" "$APP_URL/login"
