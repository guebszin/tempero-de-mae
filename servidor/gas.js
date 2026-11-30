// ================================================================
// IMITAÇÃO DO GOOGLE APPS SCRIPT (roda dentro do servidor Node)
// Este texto é executado dentro do "contexto" de cada restaurante,
// junto com os arquivos .gs, que continuam iguais aos do Google.
// Os dados ficam em memória; o servidor grava no PostgreSQL o que
// mudou ao fim de cada chamada (ver index.js).
// Funções do servidor de verdade chegam por __host (criptografia,
// UUID, endereço público).
// ================================================================
(function (global) {
  const host = global.__host;

  // ---------- Estado (planilhas, propriedades e cache) ----------
  const livros = {};          // id da planilha -> { nomeAba: Sheet }
  const propriedades = {};    // chave -> texto
  const cache = {};           // chave -> { v: texto, expira: ms }
  const sujos = { abas: new Set(), livrosApagados: new Set(), props: new Set(), cache: new Set() };
  const LIVRO_PRINCIPAL = 'principal';

  function ehData(v) { return Object.prototype.toString.call(v) === '[object Date]'; }

  // Como a planilha do Google trata o que é gravado
  function conv(v) {
    if (ehData(v)) return new Date(v.getTime());
    if (typeof v === 'string') {
      if (v.startsWith("'")) return v.slice(1);
      if (/^-?\d+(\.\d+)?$/.test(v.trim()) && v.trim() !== '') return Number(v);
    }
    if (v === null || v === undefined) return '';
    return v;
  }

  function copiaCelula(c) { return ehData(c) ? new Date(c.getTime()) : (c === undefined ? '' : c); }

  function marcar(sheet) { sujos.abas.add(sheet.livro + '\u0001' + sheet.nome); }

  function Sheet(nome, livro, linhas) { this.nome = nome; this.livro = livro; this.rows = linhas || []; }

  function ultimaComDados(s) {
    let n = s.rows.length;
    while (n > 1 && !(s.rows[n - 1] || []).some(c => c !== '' && c !== undefined && c !== null)) n--;
    return n;
  }

  Sheet.prototype.getName = function () { return this.nome; };
  Sheet.prototype.getDataRange = function () {
    const s = this;
    return {
      getValues: () => s.rows.filter((r, i) => i === 0 || i < ultimaComDados(s)).map(r => r.map(copiaCelula))
    };
  };
  Sheet.prototype.getLastRow = function () { return this.rows.length ? ultimaComDados(this) : 0; };
  Sheet.prototype.getLastColumn = function () { return Math.max(0, ...this.rows.map(r => r.length)); };
  Sheet.prototype.getMaxRows = function () { return Math.max(1000, this.rows.length); };
  Sheet.prototype.setFrozenRows = function () { return this; };
  Sheet.prototype.autoResizeColumns = function () { return this; };
  Sheet.prototype.clearContents = function () { this.rows = []; marcar(this); return this; };
  Sheet.prototype.clear = Sheet.prototype.clearContents;
  Sheet.prototype.deleteRows = function (ini, n) { this.rows.splice(ini - 1, n); marcar(this); };
  Sheet.prototype.deleteRow = function (r) { this.deleteRows(r, 1); };
  Sheet.prototype.appendRow = function (r) {
    const n = ultimaComDados(this);
    this.rows.splice(n, this.rows.length - n);
    this.rows.push(r.map(conv));
    marcar(this);
    return this;
  };
  Sheet.prototype.getRange = function (row, col, nr, nc) {
    const s = this;
    if (typeof row === 'string') throw new Error('Intervalo em A1 não é suportado: ' + row);
    nr = nr || 1; nc = nc || 1;
    const garantir = () => { while (s.rows.length < row + nr - 1) s.rows.push([]); };
    const faixa = {
      getValues: () => {
        const o = [];
        for (let i = 0; i < nr; i++) {
          const r = s.rows[row - 1 + i] || [];
          const l = [];
          for (let j = 0; j < nc; j++) l.push(copiaCelula(r[col - 1 + j]));
          o.push(l);
        }
        return o;
      },
      getValue: () => copiaCelula((s.rows[row - 1] || [])[col - 1]),
      getDisplayValues: () => {
        const o = [];
        for (let i = 0; i < nr; i++) {
          const r = s.rows[row - 1 + i] || [];
          const l = [];
          for (let j = 0; j < nc; j++) l.push(String(r[col - 1 + j] ?? ''));
          o.push(l);
        }
        return o;
      },
      createTextFinder: (texto) => ({
        matchEntireCell() { return this; },
        findAll() {
          const out = [];
          for (let i = 0; i < nr; i++) {
            const r = s.rows[row - 1 + i] || [];
            for (let j = 0; j < nc; j++) if (String(r[col - 1 + j]) === String(texto)) out.push({ getRow: () => row + i });
          }
          return out;
        }
      }),
      setValue: v => { garantir(); s.rows[row - 1][col - 1] = conv(v); marcar(s); return faixa; },
      setValues: vals => {
        garantir();
        vals.forEach((l, i) => l.forEach((v, j) => {
          s.rows[row - 1 + i] = s.rows[row - 1 + i] || [];
          s.rows[row - 1 + i][col - 1 + j] = conv(v);
        }));
        marcar(s);
        return faixa;
      },
      clearContent: () => {
        for (let i = 0; i < nr; i++) {
          const r = s.rows[row - 1 + i];
          if (!r) continue;
          for (let j = 0; j < nc; j++) r[col - 1 + j] = '';
        }
        marcar(s);
        return faixa;
      },
      setFontWeight() { return faixa; },
      setNumberFormat() { return faixa; },
      setBackground() { return faixa; }
    };
    return faixa;
  };

  function planilha(id) {
    const l = livros[id];
    return {
      getId: () => id,
      getName: () => id,
      getSheetByName: n => l[n] || null,
      getSheets: () => Object.values(l),
      deleteSheet: sh => { delete l[sh.nome]; sujos.abas.add(id + '\u0001' + sh.nome); },
      insertSheet: n => { l[n] = new Sheet(n, id, []); marcar(l[n]); return l[n]; },
      getSpreadsheetTimeZone: () => 'America/Sao_Paulo',
      setSpreadsheetTimeZone: () => {}
    };
  }

  global.SpreadsheetApp = {
    flush: () => {},
    openById: id => {
      if (livros[id]) return planilha(id);
      if (String(id).startsWith('teste-')) throw new Error('Arquivo não encontrado');
      if (!livros[LIVRO_PRINCIPAL]) livros[LIVRO_PRINCIPAL] = {};
      return planilha(LIVRO_PRINCIPAL);
    },
    create: () => {
      const id = 'teste-' + host.uuid();
      livros[id] = { Sheet1: new Sheet('Sheet1', id, []) };
      marcar(livros[id].Sheet1);
      return planilha(id);
    }
  };

  // ---------- Propriedades e cache ----------
  global.PropertiesService = {
    getScriptProperties: () => ({
      getProperty: k => Object.prototype.hasOwnProperty.call(propriedades, k) ? propriedades[k] : null,
      setProperty: (k, v) => { propriedades[k] = String(v); sujos.props.add(k); },
      deleteProperty: k => { delete propriedades[k]; sujos.props.add(k); },
      getProperties: () => Object.assign({}, propriedades),
      getKeys: () => Object.keys(propriedades)
    })
  };

  function cacheVivo(k) {
    const item = cache[k];
    if (!item) return null;
    if (item.expira && item.expira < Date.now()) { delete cache[k]; sujos.cache.add(k); return null; }
    return item.v;
  }
  function cachePut(k, v, seg) {
    const s = Math.min(Number(seg) || 600, 21600);
    cache[k] = { v: String(v), expira: Date.now() + s * 1000 };
    sujos.cache.add(k);
  }
  const objetoCache = {
    get: k => cacheVivo(k),
    put: (k, v, seg) => cachePut(k, v, seg),
    remove: k => { delete cache[k]; sujos.cache.add(k); },
    getAll: ks => { const o = {}; ks.forEach(k => { const v = cacheVivo(k); if (v !== null) o[k] = v; }); return o; },
    putAll: (o, seg) => Object.keys(o).forEach(k => cachePut(k, o[k], seg)),
    removeAll: ks => ks.forEach(k => { delete cache[k]; sujos.cache.add(k); })
  };
  global.CacheService = { getScriptCache: () => objetoCache, getUserCache: () => objetoCache };

  // Uma chamada por vez em cada restaurante: a trava não precisa esperar
  const trava = { waitLock() {}, tryLock() { return true; }, releaseLock() {}, hasLock() { return true; } };
  global.LockService = { getScriptLock: () => trava, getUserLock: () => trava, getDocumentLock: () => trava };

  // ---------- Utilidades ----------
  const enc = new TextEncoder();
  const paraBytes = v => typeof v === 'string' ? Array.from(enc.encode(v)) : Array.from(v).map(b => (b + 256) % 256);
  const comSinal = a => a.map(b => b > 127 ? b - 256 : b);

  function formatarData(d, tz, formato) {
    const partes = {};
    new Intl.DateTimeFormat('en-GB', {
      timeZone: tz || 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
    }).formatToParts(d).forEach(p => { partes[p.type] = p.value; });
    return String(formato)
      .replace(/yyyy/g, partes.year)
      .replace(/MM/g, partes.month)
      .replace(/dd/g, partes.day)
      .replace(/HH/g, partes.hour)
      .replace(/mm/g, partes.minute)
      .replace(/ss/g, partes.second);
  }

  global.Utilities = {
    DigestAlgorithm: { SHA_256: 'sha256', MD5: 'md5', SHA_1: 'sha1' },
    Charset: { UTF_8: 'UTF_8' },
    computeDigest: (alg, v) => comSinal(host.resumo(alg, paraBytes(v))),
    base64Encode: v => host.base64(paraBytes(v), false),
    base64EncodeWebSafe: v => host.base64(paraBytes(v), true),
    getUuid: () => host.uuid(),
    formatDate: formatarData,
    sleep: () => {}
  };
  global.Session = {
    getScriptTimeZone: () => 'America/Sao_Paulo',
    getActiveUser: () => ({ getEmail: () => '' }),
    getEffectiveUser: () => ({ getEmail: () => '' })
  };
  global.Logger = { log: (...a) => host.log(a.map(String).join(' ')) };
  global.ScriptApp = { getService: () => ({ getUrl: () => host.urlPublica() }) };
  global.HtmlService = {};

  // ---------- Carregar e coletar (usado pelo servidor) ----------
  function reviver(c) { return c && typeof c === 'object' && c.__d !== undefined ? new Date(c.__d) : c; }
  function serializar(c) { return ehData(c) ? { __d: c.getTime() } : c; }

  global.__carregarEstado = function (texto) {
    const e = JSON.parse(texto);
    Object.keys(e.abas || {}).forEach(id => {
      livros[id] = livros[id] || {};
      Object.keys(e.abas[id]).forEach(nome => {
        livros[id][nome] = new Sheet(nome, id, e.abas[id][nome].map(r => r.map(reviver)));
      });
    });
    Object.assign(propriedades, e.props || {});
    Object.keys(e.cache || {}).forEach(k => { cache[k] = e.cache[k]; });
  };

  global.__temDados = function () {
    return !!(livros[LIVRO_PRINCIPAL] && Object.keys(livros[LIVRO_PRINCIPAL]).length);
  };

  global.__criarAbas = function (estrutura) {
    livros[LIVRO_PRINCIPAL] = livros[LIVRO_PRINCIPAL] || {};
    Object.keys(estrutura).forEach(n => {
      const sh = new Sheet(n, LIVRO_PRINCIPAL, [estrutura[n].slice()]);
      livros[LIVRO_PRINCIPAL][n] = sh;
      marcar(sh);
    });
  };

  // O que mudou desde a última coleta, pronto para gravar no banco
  global.__coletarMudancas = function () {
    const abas = [];
    sujos.abas.forEach(chave => {
      const [id, nome] = chave.split('\u0001');
      const sh = livros[id] && livros[id][nome];
      abas.push({ livro: id, aba: nome, linhas: sh ? JSON.stringify(sh.rows.map(r => r.map(serializar))) : null });
    });
    const props = [];
    sujos.props.forEach(k => props.push({ chave: k, valor: Object.prototype.hasOwnProperty.call(propriedades, k) ? propriedades[k] : null }));
    const caches = [];
    sujos.cache.forEach(k => {
      if (/(^|_)aba_/.test(k)) return;   // cópias de abas: só em memória
      const item = cache[k];
      caches.push({ chave: k, valor: item ? item.v : null, expira: item ? item.expira : 0 });
    });
    sujos.abas.clear(); sujos.props.clear(); sujos.cache.clear();
    return JSON.stringify({ abas, props, caches });
  };
})(globalThis);
