#!/usr/bin/env bash
# Teste completo do servidor Node com banco local (PGlite) do zero.
set -e
cd "$(dirname "$0")/.."
export PASTA_DADOS=$(mktemp -d)/pg PORT=3999
node admin.js novo tempero-de-mae "Tempero de Mãe" "Luis Guilherme" dono@exemplo.com SenhaForte123 >/dev/null
node index.js > /tmp/servidor_teste.log 2>&1 &
SRV=$!; trap 'kill $SRV 2>/dev/null' EXIT
sleep 4
python3 testes/teste_navegador.py
