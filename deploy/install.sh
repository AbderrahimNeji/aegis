#!/usr/bin/env bash
# Install or update Aegis on a Linux server, as a public demo over HTTPS. Safe to run again. See docs/deploy.md.
#   ./deploy/install.sh                      free address made from the server's IP (aegis-<ip>.sslip.io)
#   ./deploy/install.sh aegis.example.com    your own domain, with its DNS record pointing to the server
set -euo pipefail
cd "$(dirname "$0")/.."

say() { printf '\n==> %s\n' "$*"; }
die() { printf 'error: %s\n' "$*" >&2; exit 1; }
value() { sed -n "s|^$1=||p" .env | tail -1; }
put() { # put NAME VALUE: replace the line in .env, or add it
  { grep -v "^$1=" .env || true; echo "$1=$2"; } > .env.new
  cat .env.new > .env && rm .env.new
}

SUDO=""
[ "$(id -u)" = 0 ] || SUDO=sudo

if ! command -v docker > /dev/null; then
  [ "$(uname -s)" = Linux ] || die "install Docker first"
  say "Installing Docker"
  curl -fsSL https://get.docker.com -o /tmp/get-docker.sh
  $SUDO sh /tmp/get-docker.sh
fi
DOCKER=(docker)
docker info > /dev/null 2>&1 || DOCKER=($SUDO docker)
"${DOCKER[@]}" info > /dev/null 2>&1 || die "Docker is not running"
if [ -r /proc/meminfo ] && [ "$(awk '/MemTotal/ {print int($2 / 1024)}' /proc/meminfo)" -lt 3500 ]; then
  echo "warning: less than 4 GB of memory, building the images may fail"
fi

say "Settings (.env)"
[ -f .env ] || cp .env.example .env
chmod 600 .env
DOMAIN="${1:-$(value AEGIS_DOMAIN)}"
if [ -z "$DOMAIN" ]; then
  IP=$(curl -4fsS --max-time 10 https://api.ipify.org) || die "public address not found: give a domain"
  DOMAIN="aegis-${IP//./-}.sslip.io"
fi
[[ "$DOMAIN" =~ ^[A-Za-z0-9.-]+$ ]] || die "not a domain name: $DOMAIN"
put AEGIS_DOMAIN "$DOMAIN"
case "$(value AEGIS_SECRET_KEY)" in "" | *change-me*) put AEGIS_SECRET_KEY "$(openssl rand -hex 32)" ;; esac
# Postgres reads its password only when the database is created: an existing one is never changed.
[ -n "$(value POSTGRES_PASSWORD)" ] || put POSTGRES_PASSWORD "$(openssl rand -hex 24)"
# Anybody can sign up on a public demo: unless you chose otherwise, only the demo bots may be attacked.
[ -n "$(value AEGIS_TARGETS)" ] || put AEGIS_TARGETS demo
put COMPOSE_FILE docker-compose.yml:docker-compose.prod.yml # plain `docker compose` commands now mean production
echo "address: https://$DOMAIN, allowed targets: $(value AEGIS_TARGETS)"

say "Shield classifier"
python3 scripts/get_model.py || echo "warning: no classifier, Shield uses its rules only"

say "Building and starting (several minutes the first time)"
"${DOCKER[@]}" compose up -d --build --wait --remove-orphans

say "Waiting for https://$DOMAIN"
INSECURE=()
[ "$DOMAIN" != localhost ] || INSECURE=(-k) # Caddy signs localhost with its own authority
for _ in $(seq 36); do
  if curl -fsS "${INSECURE[@]+"${INSECURE[@]}"}" --max-time 5 "https://$DOMAIN/health" > /dev/null 2>&1; then
    say "Aegis is online: https://$DOMAIN"
    exit 0
  fi
  sleep 5
done
"${DOCKER[@]}" compose logs --tail 20 caddy
die "the services run, but https://$DOMAIN does not answer. Check that ports 80 and 443 are open in your provider's firewall and that the domain points to this server, then run this script again."
