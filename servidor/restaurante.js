// ================================================================
// UM RESTAURANTE EM EXECUÇÃO
// Cada restaurante tem o seu próprio "contexto": uma cópia isolada do
// código .gs com os seus dados. Um restaurante nunca enxerga as
// variáveis nem os dados de outro.
// ================================================================
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const PASTA_GS = process.env.PASTA_CODIGO || path.join(__dirname, '..', 'apps-script');

// Funções que existem no Google mas não são chamadas pelas telas
const BLOQUEADAS = new Set(['doGet', 'incluir', 'verificarEstrutura', 'exportarParaServidor']);

// Código dos .gs (Config primeiro, os demais em ordem alfabética, como nos testes)
function lerCodigo() {
  const arquivos = fs.readdirSync(PASTA_GS).filter(n => n.endsWith('.gs'))
    .sort((a, b) => (a !== 'Config.gs') - (b !== 'Config.gs') || a.localeCompare(b));
  const texto = arquivos.map(n => fs.readFileSync(path.join(PASTA_GS, n), 'utf8')).join('\n');
  const publicas = new Set();
  const re = /^function\s+([A-Za-z0-9]+)\s*\(/gm;
  let m;
  while ((m = re.exec(texto))) if (!m[1].endsWith('_') && !BLOQUEADAS.has(m[1])) publicas.add(m[1]);
  return { texto, publicas };
}

const CODIGO = lerCodigo();
const SCRIPT_GAS = new vm.Script(fs.readFileSync(path.join(__dirname, 'gas.js'), 'utf8'), { filename: 'gas.js' });
const SCRIPT_GS = new vm.Script(CODIGO.texto, { filename: 'apps-script.gs' });
const SCRIPT_FIM = new vm.Script(`
  globalThis.__novaExecucao = function () {
    memoriaExecucao_ = {}; versaoDadosAtual_ = null; planilhaAberta_ = null; emGravacao_ = false;
    try { bancoTesteAtivo_ = false; } catch (e) {}
  };
  globalThis.__chamar = function (nome, argsTexto) {
    __novaExecucao();
    const fn = globalThis[nome];
    if (typeof fn !== 'function') throw new Error('Função inexistente: ' + nome);
    const r = fn.apply(null, JSON.parse(argsTexto));
    return r === undefined ? 'null' : JSON.stringify(r);
  };
  globalThis.__criarEstruturaPadrao = function () { __criarAbas(ESTRUTURA); };
`);

class Restaurante {
  constructor(id, nome, banco) {
    this.id = id;
    this.nome = nome;
    this.banco = banco;
    this.fila = Promise.resolve();
    this.contexto = null;
  }

  urlPublica() {
    const base = (process.env.URL_PUBLICA || process.env.RENDER_EXTERNAL_URL || 'http://localhost:' + (process.env.PORT || 3000)).replace(/\/$/, '');
    return base + '/' + this.id;
  }

  async carregar() {
    const contexto = vm.createContext({
      console,
      TextEncoder,
      __host: {
        uuid: () => crypto.randomUUID(),
        resumo: (alg, bytes) => Array.from(crypto.createHash(alg).update(Buffer.from(bytes)).digest()),
        base64: (bytes, seguro) => {
          const t = Buffer.from(bytes).toString('base64');
          return seguro ? t.replace(/\+/g, '-').replace(/\//g, '_') : t;
        },
        urlPublica: () => this.urlPublica(),
        log: (texto) => console.log('[' + this.id + '] ' + texto)
      }
    });
    SCRIPT_GAS.runInContext(contexto);
    SCRIPT_GS.runInContext(contexto);
    SCRIPT_FIM.runInContext(contexto);

    const estado = { abas: {}, props: {}, cache: {} };
    const abas = await this.banco.consultar('select livro, aba, linhas from app.abas where restaurante_id = $1', [this.id]);
    abas.rows.forEach(l => {
      estado.abas[l.livro] = estado.abas[l.livro] || {};
      estado.abas[l.livro][l.aba] = typeof l.linhas === 'string' ? JSON.parse(l.linhas) : l.linhas;
    });
    const props = await this.banco.consultar('select chave, valor from app.propriedades where restaurante_id = $1', [this.id]);
    props.rows.forEach(l => { estado.props[l.chave] = l.valor; });
    const caches = await this.banco.consultar('select chave, valor, expira_em from app.cache where restaurante_id = $1 and expira_em > $2', [this.id, Date.now()]);
    caches.rows.forEach(l => { estado.cache[l.chave] = { v: l.valor, expira: Number(l.expira_em) }; });

    contexto.__carregarEstado(JSON.stringify(estado));
    this.contexto = contexto;
    return this;
  }

  temDados() { return this.contexto.__temDados(); }

  podeChamar(nome) { return CODIGO.publicas.has(nome); }

  // Executa uma função do sistema (como o google.script.run) e grava o que mudou
  async chamar(nome, args) {
    let resultado, falha = null;
    try {
      resultado = JSON.parse(this.contexto.__chamar(nome, JSON.stringify(args || [])));
    } catch (erro) {
      falha = erro;
    }
    await this.gravar();
    if (falha) throw falha;
    return resultado;
  }

  // Para scripts de manutenção: chama também funções internas
  async executar(fn) {
    this.contexto.__novaExecucao();
    const r = fn(this.contexto);
    await this.gravar();
    return r;
  }

  gravar() {
    const mudancas = JSON.parse(this.contexto.__coletarMudancas());
    if (!mudancas.abas.length && !mudancas.props.length && !mudancas.caches.length) return this.fila;

    const id = this.id;
    const tarefa = this.fila.then(() => this.banco.transacao(async (q) => {
      for (const a of mudancas.abas) {
        if (a.linhas === null) {
          await q('delete from app.abas where restaurante_id = $1 and livro = $2 and aba = $3', [id, a.livro, a.aba]);
        } else {
          await q(`insert into app.abas (restaurante_id, livro, aba, linhas, atualizado_em) values ($1, $2, $3, $4::jsonb, now())
                   on conflict (restaurante_id, livro, aba) do update set linhas = excluded.linhas, atualizado_em = now()`,
                  [id, a.livro, a.aba, a.linhas]);
        }
      }
      for (const p of mudancas.props) {
        if (p.valor === null) await q('delete from app.propriedades where restaurante_id = $1 and chave = $2', [id, p.chave]);
        else await q(`insert into app.propriedades (restaurante_id, chave, valor) values ($1, $2, $3)
                      on conflict (restaurante_id, chave) do update set valor = excluded.valor`, [id, p.chave, p.valor]);
      }
      for (const c of mudancas.caches) {
        if (c.valor === null) await q('delete from app.cache where restaurante_id = $1 and chave = $2', [id, c.chave]);
        else await q(`insert into app.cache (restaurante_id, chave, valor, expira_em) values ($1, $2, $3, $4)
                      on conflict (restaurante_id, chave) do update set valor = excluded.valor, expira_em = excluded.expira_em`,
                     [id, c.chave, c.valor, c.expira]);
      }
    }));
    // Falha ao gravar: recarrega do banco para memória e banco não divergirem
    this.fila = tarefa.catch(async (erro) => {
      console.error('[' + id + '] Erro ao gravar no banco: ' + erro.message);
      await this.carregar().catch(e => console.error(e));
    });
    return tarefa;
  }
}

module.exports = { Restaurante, CODIGO, PASTA_GS };
