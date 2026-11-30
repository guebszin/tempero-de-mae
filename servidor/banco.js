// ================================================================
// BANCO DE DADOS (PostgreSQL)
// Com DATABASE_URL (Supabase, Render...) usa o PostgreSQL de verdade.
// Sem ela, usa o PGlite (PostgreSQL embutido) numa pasta local, só para
// desenvolver e testar no computador.
// As tabelas ficam no esquema "app", fora do alcance da API pública do
// Supabase, e com segurança por linha ligada (ninguém de fora lê nada).
// ================================================================
const path = require('path');

const ESQUEMA = `
create schema if not exists app;

create table if not exists app.restaurantes (
  id          text primary key,
  nome        text not null,
  status      text not null default 'ATIVO',
  criado_em   timestamptz not null default now()
);

-- Cada aba da planilha de cada restaurante (linhas em JSON)
create table if not exists app.abas (
  restaurante_id text not null references app.restaurantes(id) on delete cascade,
  livro          text not null,
  aba            text not null,
  linhas         jsonb not null,
  atualizado_em  timestamptz not null default now(),
  primary key (restaurante_id, livro, aba)
);

-- Convites, logins salvos, tutorial visto, configurações
create table if not exists app.propriedades (
  restaurante_id text not null references app.restaurantes(id) on delete cascade,
  chave          text not null,
  valor          text not null,
  primary key (restaurante_id, chave)
);

-- Sessões e travas de login (com validade)
create table if not exists app.cache (
  restaurante_id text not null references app.restaurantes(id) on delete cascade,
  chave          text not null,
  valor          text not null,
  expira_em      bigint not null,
  primary key (restaurante_id, chave)
);

alter table app.restaurantes enable row level security;
alter table app.abas enable row level security;
alter table app.propriedades enable row level security;
alter table app.cache enable row level security;
`;

async function abrirBanco() {
  let consultar, transacao, fechar;

  if (process.env.DATABASE_URL) {
    const { Pool } = require('pg');
    const url = process.env.DATABASE_URL;
    const local = /localhost|127\.0\.0\.1/.test(url);
    const pool = new Pool({
      connectionString: url,
      ssl: local ? false : { rejectUnauthorized: false },
      max: 5
    });
    consultar = (sql, params) => pool.query(sql, params);
    transacao = async (fn) => {
      const cliente = await pool.connect();
      try {
        await cliente.query('begin');
        await fn((sql, params) => cliente.query(sql, params));
        await cliente.query('commit');
      } catch (erro) {
        await cliente.query('rollback').catch(() => {});
        throw erro;
      } finally {
        cliente.release();
      }
    };
    fechar = () => pool.end();
  } else {
    const { PGlite } = require('@electric-sql/pglite');
    const pasta = process.env.PASTA_DADOS || path.join(__dirname, 'dados-locais');
    const db = new PGlite(pasta);
    await db.waitReady;
    consultar = (sql, params) => db.query(sql, params);
    transacao = (fn) => db.transaction(tx => fn((sql, params) => tx.query(sql, params)));
    fechar = () => db.close();
    console.log('Banco local (PGlite) em ' + pasta);
  }

  // Cria as tabelas (comando por comando, para funcionar nos dois)
  for (const comando of ESQUEMA.split(';').map(c => c.trim()).filter(Boolean)) {
    await consultar(comando);
  }

  return { consultar, transacao, fechar };
}

module.exports = { abrirBanco };
