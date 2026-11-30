// ================================================================
// MONTA A PÁGINA DO SISTEMA
// Junta o Index.html com os arquivos que ele inclui (como o Google faz)
// e troca o google.script.run por chamadas ao servidor (fetch).
// ================================================================
const fs = require('fs');
const path = require('path');
const { PASTA_GS } = require('./restaurante');

const PONTE = `<script>
// Ponte: as telas continuam usando google.script.run; aqui ele vira fetch.
(function () {
  var base = location.pathname.replace(/\\/+$/, '');
  function criar(sucesso, falha) {
    return new Proxy({}, { get: function (_, nome) {
      if (nome === 'withSuccessHandler') return function (f) { return criar(f, falha); };
      if (nome === 'withFailureHandler') return function (f) { return criar(sucesso, f); };
      if (typeof nome !== 'string') return undefined;
      return function () {
        var args = Array.prototype.slice.call(arguments);
        fetch(base + '/api/' + encodeURIComponent(nome), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ args: args })
        }).then(function (r) {
          return r.json().catch(function () { throw new Error('Resposta inválida do servidor (' + r.status + ').'); });
        }).then(function (resposta) {
          if (resposta.ok) { if (sucesso) sucesso(resposta.resultado); }
          else if (falha) falha(new Error(resposta.erro || 'Erro no servidor.'));
        }).catch(function (erro) {
          if (falha) falha(new Error(/fetch|network/i.test(String(erro && erro.message))
            ? 'Sem conexão com o servidor. Verifique a internet e tente de novo.' : erro.message));
        });
      };
    } });
  }
  window.google = { script: {
    run: criar(null, null),
    url: { getLocation: function (cb) {
      var p = {};
      new URLSearchParams(location.search).forEach(function (v, k) { p[k] = v; });
      setTimeout(function () { cb({ parameter: p, parameters: {}, hash: location.hash.slice(1) }); }, 0);
    } },
    history: { replace: function () { history.replaceState(null, '', base); } }
  } };
})();
</script>`;

function montarPagina() {
  const ler = n => fs.readFileSync(path.join(PASTA_GS, n), 'utf8');
  let html = ler('Index.html').replace(/<\?!= incluir\('(\w+)'\); \?>/g, (_, nome) => ler(nome + '.html'));
  if (html.includes('<?')) throw new Error('Index.html tem marcações do Google que não foram tratadas.');

  const cabeca = '<meta charset="utf-8">\n' +
    '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n' +
    (/<title>/i.test(html) ? '' : '<title>Tempero de Mãe</title>\n') +
    PONTE + '\n';
  html = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, m => m + '\n' + cabeca) : cabeca + html;
  return html;
}

module.exports = { montarPagina };
