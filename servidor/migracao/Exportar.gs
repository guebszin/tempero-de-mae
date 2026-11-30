// ================================================================
// EXPORTAR.gs
// Envia todos os dados desta planilha (e as propriedades do script)
// para o servidor novo (Render + Supabase). Rodar pelo editor, uma vez,
// na hora da mudança: copiar para o editor do Apps Script como um arquivo
// novo (Exportar.gs) e executar. Pede autorização para acessar a internet.
// Usa duas propriedades do script, apagadas depois:
//   EXPORTAR_URL   ex.: https://tempero-de-mae.onrender.com
//   EXPORTAR_CHAVE a CHAVE_ADMIN configurada no Render
// ================================================================
function exportarParaServidor() {
  const propriedades = PropertiesService.getScriptProperties();
  const url = String(propriedades.getProperty('EXPORTAR_URL') || '').replace(/\/$/, '');
  const chave = propriedades.getProperty('EXPORTAR_CHAVE') || '';
  if (!url || !chave) throw new Error('Configure EXPORTAR_URL e EXPORTAR_CHAVE nas propriedades do script.');

  const planilha = SpreadsheetApp.openById(CONFIG.PLANILHA_ID);
  const abas = {};
  Object.keys(ESTRUTURA).concat(planilha.getSheets().map(a => a.getName())).forEach(nome => {
    if (abas[nome]) return;
    const aba = planilha.getSheetByName(nome);
    if (!aba) return;
    abas[nome] = aba.getDataRange().getValues().map(linha => linha.map(celula =>
      Object.prototype.toString.call(celula) === '[object Date]' ? { __d: celula.getTime() } : celula));
  });

  // Propriedades: tudo, menos as do modo teste e as desta exportação
  const todas = propriedades.getProperties();
  const levar = {};
  Object.keys(todas).forEach(k => {
    if (k.indexOf('teste_') === 0 || k.indexOf('PLANILHA_TESTE_ID') === 0 || k.indexOf('EXPORTAR_') === 0) return;
    levar[k] = todas[k];
  });

  const resposta = UrlFetchApp.fetch(url + '/admin/importar/tempero-de-mae', {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + chave },
    payload: JSON.stringify({ nome: 'Tempero de Mãe', abas: abas, propriedades: levar }),
    muteHttpExceptions: true
  });

  Logger.log(resposta.getResponseCode() + ' ' + resposta.getContentText());
  return resposta.getContentText();
}
