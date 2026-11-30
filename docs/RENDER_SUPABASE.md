# Publicar no Render + Supabase

O servidor novo fica na pasta `servidor/` deste repositório. Ele roda **o mesmo código** da pasta `apps-script/`: cada melhoria feita no sistema vale para o Google e para o Render ao mesmo tempo, até a virada.

## Como funciona

```
Navegador (mesmas telas)  ──fetch──▶  Render: servidor Node.js  ──▶  Supabase: PostgreSQL
                                       (servidor/index.js)            (esquema "app")
```

- **Vários restaurantes**: cada restaurante tem um endereço próprio (`/tempero-de-mae`, `/sabor-caseiro`…) e dados separados. No servidor, cada um roda numa área isolada; no banco, toda linha leva o `restaurante_id`.
- **Banco**: tabelas `app.restaurantes`, `app.abas` (cada aba da planilha), `app.propriedades` (convites, logins salvos, tutorial) e `app.cache` (sessões). Ficam fora da API pública do Supabase e com segurança por linha ligada.
- Os dados ficam também em memória no servidor (respostas rápidas); toda alteração é gravada no banco antes de a resposta voltar para a tela.
- O "modo teste" funciona igual: cria uma cópia fictícia separada dentro do mesmo restaurante.

## Passo a passo (uma vez)

### 1. Supabase (banco)
1. Em supabase.com, **New project**. Nome: `tempero-de-mae`. Região: **East US (North Virginia)** — perto do servidor do Render. Anote a senha do banco.
2. Quando o projeto ficar pronto: botão **Connect** → aba **Session pooler** → copie o endereço (`postgresql://postgres.xxxx:[YOUR-PASSWORD]@aws-0-us-east-1.pooler.supabase.com:5432/postgres`) e troque `[YOUR-PASSWORD]` pela senha.

### 2. Render (servidor)
1. Em render.com, **New → Blueprint** e escolha o repositório `guebszin/tempero-de-mae`. O Render lê o arquivo `render.yaml`.
2. Em `DATABASE_URL`, cole o endereço do Supabase. `CHAVE_ADMIN` é gerada sozinha.
3. **Apply**. Em alguns minutos o endereço aparece (ex.: `https://tempero-de-mae.onrender.com`). Abrir `/saude` deve mostrar `ok`.

### 3. Levar os dados da planilha
Com o servidor no ar, os dados vão do Google para o Supabase pela função `exportarParaServidor` (arquivo `servidor/migracao/Exportar.gs`, copiado para o editor do Apps Script só na hora da mudança), rodada pelo editor com as propriedades `EXPORTAR_URL` e `EXPORTAR_CHAVE` (= `CHAVE_ADMIN` do Render). Depois as duas propriedades são apagadas. Pode ser repetido (com `?substituir=1`) até a virada.

## Plano grátis × pago
- **Render free**: o servidor "dorme" após ~15 min sem uso; o primeiro acesso depois disso leva perto de 1 minuto. Para uso real, trocar `plan: free` por `plan: starter` no `render.yaml`.
- **Supabase free**: pausa após 1 semana sem nenhum acesso (não acontece com uso diário). Backups diários no plano pago.

## Cadastrar outro restaurante
```
curl -X POST https://SEU-ENDERECO/admin/restaurantes \
  -H "Authorization: Bearer <CHAVE_ADMIN>" -H "Content-Type: application/json" \
  -d '{"id":"sabor-caseiro","nome":"Sabor Caseiro","dono":{"nome":"Ana Lima","email":"ana@exemplo.com","senha":"SenhaForte123"}}'
```
O restaurante passa a abrir em `https://SEU-ENDERECO/sabor-caseiro`.

## Desenvolver e testar no computador
```
cd servidor && npm install
node admin.js novo tempero-de-mae "Tempero de Mãe" "Seu Nome" voce@exemplo.com SenhaForte123
npm start            # http://localhost:3000/tempero-de-mae
npm run teste        # teste completo no navegador, com banco local do zero
```
Sem `DATABASE_URL`, o servidor usa um PostgreSQL embutido (PGlite) na pasta `servidor/dados-locais/`.

## Próximas etapas
- Trocar as abas em JSON por tabelas com colunas (relatórios direto no banco) — o código das regras não muda.
- Domínio próprio (ex.: `pedidos.temperodemae.com.br`) nas configurações do Render.
- Tela de administração da plataforma (cadastrar restaurantes, planos, cobrança da assinatura).
