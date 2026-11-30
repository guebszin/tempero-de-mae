#!/usr/bin/env bash
# ================================================================
# INSTALAÇÃO NA VPS (Ubuntu 22.04 ou 24.04), rodar como root:
#   bash /opt/tempero-de-mae/servidor/vps/instalar.sh pedidos.seudominio.com.br
# Sem domínio (só para testar, sem HTTPS):
#   bash /opt/tempero-de-mae/servidor/vps/instalar.sh
# Instala Node.js 22, PostgreSQL, Caddy (HTTPS automático), o serviço
# do sistema, backup diário do banco e o firewall.
# ================================================================
set -euo pipefail
DOMINIO="${1:-}"
PASTA=/opt/tempero-de-mae
ENV=/etc/tempero-de-mae.env

[ "$(id -u)" = 0 ] || { echo "Rode como root (sudo -i)."; exit 1; }
[ -f "$PASTA/servidor/index.js" ] || { echo "Clone o repositório em $PASTA antes (veja docs/VPS.md)."; exit 1; }

echo "== Pacotes do sistema"
apt-get update -y
apt-get install -y curl ca-certificates gnupg ufw postgresql debian-keyring debian-archive-keyring apt-transport-https

echo "== Node.js 22"
if ! node -v 2>/dev/null | grep -q '^v22'; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

echo "== Caddy (HTTPS automático)"
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y && apt-get install -y caddy
fi

echo "== Usuário do sistema"
id tempero >/dev/null 2>&1 || useradd --system --home "$PASTA" --shell /usr/sbin/nologin tempero
chown -R tempero:tempero "$PASTA"

echo "== Banco de dados"
if [ ! -f "$ENV" ]; then
  SENHA_BANCO=$(openssl rand -hex 24)
  CHAVE_ADMIN=$(openssl rand -hex 32)
  sudo -u postgres psql -v ON_ERROR_STOP=1 <<SQL
DO \$\$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'tempero') THEN
    CREATE ROLE tempero LOGIN PASSWORD '$SENHA_BANCO';
  ELSE
    ALTER ROLE tempero PASSWORD '$SENHA_BANCO';
  END IF;
END \$\$;
SQL
  sudo -u postgres psql -tc "SELECT 1 FROM pg_database WHERE datname='tempero'" | grep -q 1 || sudo -u postgres createdb -O tempero tempero
  if [ -n "$DOMINIO" ]; then URL="https://$DOMINIO"; else URL="http://$(curl -s4 https://ifconfig.me || hostname -I | cut -d' ' -f1)"; fi
  cat > "$ENV" <<CONF
PORT=3000
TZ=America/Sao_Paulo
NODE_ENV=production
DATABASE_URL=postgresql://tempero:$SENHA_BANCO@127.0.0.1:5432/tempero
CHAVE_ADMIN=$CHAVE_ADMIN
RESTAURANTE_PADRAO=tempero-de-mae
URL_PUBLICA=$URL
CONF
  chmod 600 "$ENV"
elif [ -n "$DOMINIO" ]; then
  # Já instalado antes sem domínio: passa a usar o domínio nos links (convites)
  sed -i "s#^URL_PUBLICA=.*#URL_PUBLICA=https://$DOMINIO#" "$ENV"
fi

echo "== Dependências do servidor"
cd "$PASTA/servidor"
sudo -u tempero npm ci --omit=dev

echo "== Serviço (liga sozinho e reinicia se cair)"
cat > /etc/systemd/system/tempero-de-mae.service <<UNIT
[Unit]
Description=Tempero de Mãe - sistema de pedidos
After=network.target postgresql.service

[Service]
User=tempero
WorkingDirectory=$PASTA/servidor
EnvironmentFile=$ENV
ExecStart=/usr/bin/node index.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now tempero-de-mae
systemctl restart tempero-de-mae

echo "== Endereço (Caddy)"
if [ -n "$DOMINIO" ]; then
  printf '%s {\n  encode gzip\n  reverse_proxy 127.0.0.1:3000\n}\n' "$DOMINIO" > /etc/caddy/Caddyfile
else
  printf ':80 {\n  encode gzip\n  reverse_proxy 127.0.0.1:3000\n}\n' > /etc/caddy/Caddyfile
fi
systemctl reload caddy || systemctl restart caddy

echo "== Backup diário do banco (guarda 14 dias em /var/backups/tempero)"
mkdir -p /var/backups/tempero && chown postgres /var/backups/tempero
cat > /etc/cron.d/tempero-backup <<'CRON'
30 3 * * * postgres pg_dump -Fc tempero > /var/backups/tempero/tempero-$(date +\%F).dump && find /var/backups/tempero -name '*.dump' -mtime +14 -delete
CRON

echo "== Firewall"
ufw allow OpenSSH >/dev/null; ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null

sleep 3
if curl -fs http://127.0.0.1:3000/saude >/dev/null; then
  echo; echo "Pronto! Sistema no ar: $(grep URL_PUBLICA $ENV | cut -d= -f2)"
else
  echo; echo "O serviço não respondeu. Veja: journalctl -u tempero-de-mae -n 50"
fi
echo "Configurações (senhas) em $ENV — não compartilhe este arquivo."
