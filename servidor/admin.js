// ================================================================
// MANUTENÇÃO (rodar no terminal, com a mesma DATABASE_URL do servidor)
//
//   Criar um restaurante novo com o administrador (dono):
//     node admin.js novo <id> "<Nome do restaurante>" "<Nome do dono>" <email> <senha>
//     ex.: node admin.js novo sabor-caseiro "Sabor Caseiro" "Ana Lima" ana@x.com SenhaForte123
//
//   Importar os dados da planilha do Google (arquivo gerado pelo exportarParaServidor):
//     node admin.js importar <id> "<Nome do restaurante>" <arquivo.json>
//
//   Listar restaurantes:
//     node admin.js listar
// ================================================================
process.env.TZ = process.env.TZ || 'America/Sao_Paulo';
const fs = require('fs');
const { abrirBanco } = require('./banco');
const { Restaurante } = require('./restaurante');

const ID_VALIDO = /^[a-z0-9][a-z0-9-]{1,39}$/;

async function main() {
  const [comando, ...args] = process.argv.slice(2);
  const banco = await abrirBanco();
  try {
    if (comando === 'listar') {
      const r = await banco.consultar('select id, nome, status, criado_em from app.restaurantes order by criado_em');
      r.rows.forEach(l => console.log(l.id.padEnd(24), l.status.padEnd(8), l.nome));
      if (!r.rows.length) console.log('Nenhum restaurante cadastrado.');
      return;
    }

    if (comando === 'novo') {
      const [id, nome, nomeDono, email, senha] = args;
      if (!ID_VALIDO.test(id || '') || !nome || !nomeDono || !email || !senha) throw new Error('Uso: node admin.js novo <id> "<Nome>" "<Nome do dono>" <email> <senha>');
      await criarRegistro(banco, id, nome);
      const r = await new Restaurante(id, nome, banco).carregar();
      if (r.temDados()) throw new Error('Este restaurante já tem dados.');
      await r.executar(ctx => { ctx.__criarEstruturaPadrao(); });
      console.log(await r.chamar('criarPrimeiroAdministrador', [nomeDono, email, senha]));
      console.log('Endereço: ' + r.urlPublica());
      return;
    }

    if (comando === 'importar') {
      const [id, nome, arquivo] = args;
      if (!ID_VALIDO.test(id || '') || !nome || !arquivo) throw new Error('Uso: node admin.js importar <id> "<Nome>" <arquivo.json>');
      const dados = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
      await criarRegistro(banco, id, nome);
      const existentes = await banco.consultar('select count(*)::int as n from app.abas where restaurante_id = $1', [id]);
      if (existentes.rows[0].n > 0) throw new Error('Este restaurante já tem dados. Nada foi importado.');
      await banco.transacao(async (q) => {
        for (const aba of Object.keys(dados.abas || {})) {
          await q('insert into app.abas (restaurante_id, livro, aba, linhas) values ($1, $2, $3, $4::jsonb)',
            [id, 'principal', aba, JSON.stringify(dados.abas[aba])]);
        }
        for (const chave of Object.keys(dados.propriedades || {})) {
          await q('insert into app.propriedades (restaurante_id, chave, valor) values ($1, $2, $3)', [id, chave, String(dados.propriedades[chave])]);
        }
      });
      const r = await new Restaurante(id, nome, banco).carregar();
      console.log('Importado: ' + Object.keys(dados.abas || {}).length + ' abas e ' + Object.keys(dados.propriedades || {}).length + ' propriedades.');
      console.log('Tem dados: ' + r.temDados() + ' · Endereço: ' + r.urlPublica());
      return;
    }

    console.log('Comandos: listar | novo | importar (veja o início deste arquivo).');
  } finally {
    await banco.fechar();
  }
}

async function criarRegistro(banco, id, nome) {
  await banco.consultar('insert into app.restaurantes (id, nome) values ($1, $2) on conflict (id) do nothing', [id, nome]);
}

main().catch(erro => { console.error('Erro: ' + erro.message); process.exit(1); });
