// ================================================================
// SERVIDOR DO SISTEMA (Node.js) — substitui o App da Web do Google
//   GET  /                       -> vai para o restaurante padrão
//   GET  /<restaurante>          -> telas do sistema daquele restaurante
//   POST /<restaurante>/api/<fn> -> chama uma função do sistema
//   GET  /saude                  -> verificação do Render
// ================================================================
process.env.TZ = process.env.TZ || 'America/Sao_Paulo';

const express = require('express');
const { abrirBanco } = require('./banco');
const { Restaurante } = require('./restaurante');
const { montarPagina } = require('./pagina');

const PORTA = Number(process.env.PORT || 3000);
const PADRAO = process.env.RESTAURANTE_PADRAO || '';
const ID_VALIDO = /^(?!admin$|saude$|api$)[a-z0-9][a-z0-9-]{1,39}$/;

async function iniciar() {
  const banco = await abrirBanco();
  const restaurantes = new Map();

  async function obter(id) {
    if (!ID_VALIDO.test(id)) return null;
    if (restaurantes.has(id)) return restaurantes.get(id);
    const r = await banco.consultar("select id, nome from app.restaurantes where id = $1 and status = 'ATIVO'", [id]);
    if (!r.rows.length) return null;
    // Guarda a promessa: duas chamadas ao mesmo tempo carregam uma vez só
    const carregando = new Restaurante(r.rows[0].id, r.rows[0].nome, banco).carregar();
    restaurantes.set(id, carregando);
    try { return await carregando; } catch (e) { restaurantes.delete(id); throw e; }
  }

  const pagina = montarPagina();
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true);
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'same-origin');
    res.set('Strict-Transport-Security', 'max-age=31536000');
    next();
  });
  app.use(express.json({ limit: '15mb' }));

  app.get('/saude', (req, res) => res.type('text').send('ok'));
  app.get('/favicon.ico', (req, res) => res.status(204).end());

  app.get('/', (req, res) => {
    if (PADRAO) return res.redirect(302, '/' + PADRAO + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : ''));
    res.status(404).type('text').send('Informe o endereço do restaurante.');
  });

  app.get('/:restaurante', async (req, res) => {
    try {
      const r = await obter(req.params.restaurante);
      if (!r) return res.status(404).type('text').send('Restaurante não encontrado.');
      res.set('Cache-Control', 'no-store');
      res.type('html').send(pagina);
    } catch (erro) {
      console.error(erro);
      res.status(500).type('text').send('Erro ao abrir o sistema.');
    }
  });

  app.post('/:restaurante/api/:funcao', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const r = await obter(req.params.restaurante);
      if (!r) return res.status(404).json({ ok: false, erro: 'Restaurante não encontrado.' });
      const nome = req.params.funcao;
      if (!r.podeChamar(nome)) return res.status(404).json({ ok: false, erro: 'Função inexistente: ' + nome });
      const args = Array.isArray(req.body && req.body.args) ? req.body.args : [];
      const resultado = await r.chamar(nome, args);
      res.json({ ok: true, resultado: resultado });
    } catch (erro) {
      res.json({ ok: false, erro: String(erro && erro.message || erro) });
    }
  });

  // ---------- Administração da plataforma (protegida por CHAVE_ADMIN) ----------
  // Usada para cadastrar restaurantes e importar os dados da planilha do Google.
  function chaveAdminValida(req) {
    const chave = process.env.CHAVE_ADMIN || '';
    const enviada = String(req.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (chave.length < 24 || enviada.length !== chave.length) return false;
    return require('crypto').timingSafeEqual(Buffer.from(enviada), Buffer.from(chave));
  }

  app.post('/admin/restaurantes', async (req, res) => {
    if (!chaveAdminValida(req)) return res.status(401).json({ ok: false, erro: 'Não autorizado.' });
    try {
      const { id, nome, dono } = req.body || {};
      if (!ID_VALIDO.test(id || '') || !nome) throw new Error('Informe id (letras minúsculas, números e hífen) e nome.');
      await banco.consultar('insert into app.restaurantes (id, nome) values ($1, $2) on conflict (id) do nothing', [id, nome]);
      restaurantes.delete(id);
      const r = await obter(id);
      if (r.temDados()) throw new Error('Este restaurante já tem dados.');
      if (dono) {
        await r.executar(ctx => ctx.__criarEstruturaPadrao());
        await r.chamar('criarPrimeiroAdministrador', [dono.nome, dono.email, dono.senha]);
      }
      res.json({ ok: true, endereco: r.urlPublica() });
    } catch (erro) {
      res.status(400).json({ ok: false, erro: erro.message });
    }
  });

  app.post('/admin/importar/:restaurante', async (req, res) => {
    if (!chaveAdminValida(req)) return res.status(401).json({ ok: false, erro: 'Não autorizado.' });
    try {
      const id = req.params.restaurante;
      const { nome, abas, propriedades } = req.body || {};
      if (!ID_VALIDO.test(id) || !abas || typeof abas !== 'object') throw new Error('Dados inválidos.');
      await banco.consultar('insert into app.restaurantes (id, nome) values ($1, $2) on conflict (id) do nothing', [id, nome || id]);
      const existentes = await banco.consultar('select count(*)::int as n from app.abas where restaurante_id = $1', [id]);
      if (existentes.rows[0].n > 0 && !req.query.substituir) throw new Error('Este restaurante já tem dados. Use ?substituir=1 para trocar tudo.');
      await banco.transacao(async (q) => {
        await q('delete from app.abas where restaurante_id = $1', [id]);
        await q('delete from app.propriedades where restaurante_id = $1', [id]);
        await q('delete from app.cache where restaurante_id = $1', [id]);
        for (const aba of Object.keys(abas)) {
          await q('insert into app.abas (restaurante_id, livro, aba, linhas) values ($1, $2, $3, $4::jsonb)', [id, 'principal', aba, JSON.stringify(abas[aba])]);
        }
        for (const chave of Object.keys(propriedades || {})) {
          await q('insert into app.propriedades (restaurante_id, chave, valor) values ($1, $2, $3)', [id, chave, String(propriedades[chave])]);
        }
      });
      restaurantes.delete(id);
      const r = await obter(id);
      res.json({ ok: true, abas: Object.keys(abas).length, propriedades: Object.keys(propriedades || {}).length, endereco: r.urlPublica() });
    } catch (erro) {
      res.status(400).json({ ok: false, erro: erro.message });
    }
  });

  // Limpa sessões vencidas de vez em quando
  setInterval(() => {
    banco.consultar('delete from app.cache where expira_em < $1', [Date.now()]).catch(() => {});
  }, 60 * 60 * 1000).unref();

  app.listen(PORTA, () => console.log('Servidor no ar na porta ' + PORTA));
}

iniciar().catch(erro => {
  console.error('Não foi possível iniciar o servidor:', erro);
  process.exit(1);
});
