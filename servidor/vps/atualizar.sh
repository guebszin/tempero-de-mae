#!/usr/bin/env bash
# Atualiza o sistema na VPS com a versão do GitHub: bash /opt/tempero-de-mae/servidor/vps/atualizar.sh
set -euo pipefail
cd /opt/tempero-de-mae
sudo -u tempero git pull --ff-only
cd servidor && sudo -u tempero npm ci --omit=dev
systemctl restart tempero-de-mae
sleep 3 && curl -fs http://127.0.0.1:3000/saude && echo " — atualizado."
