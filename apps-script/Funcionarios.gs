// ================================================================
// FUNCIONARIOS.gs
// Funcionários de cada empresa. O restaurante cadastra, edita e
// define quem pode personalizar a quentinha.
// A empresa pode SOLICITAR o cadastro de um funcionário novo (se a
// configuração dela permitir): ele fica "aguardando aprovação" e só
// entra nos pedidos depois que o restaurante aprova. Quem pode
// personalizar a quentinha é sempre decidido pelo restaurante.
// Situações: ATIVO, INATIVO, PENDENTE (aguardando aprovação) e RECUSADO.
// ================================================================

// Posição das colunas da aba FUNCIONARIOS (1 = coluna A)
const COLUNAS_FUNCIONARIOS = {
  ID: 1,
  EMPRESA: 2,
  NOME: 3,
  MATRICULA: 4,
  SETOR: 5,
  TELEFONE: 6,
  PODE_ALTERAR: 7,
  STATUS: 8,
  APROVACAO: 9     // JSON: quem solicitou, quando, resposta do restaurante
};

const SITUACOES_FUNCIONARIO = ['ATIVO', 'INATIVO', 'PENDENTE', 'RECUSADO'];

// LER TODOS OS FUNCIONÁRIOS DA PLANILHA
// (do cache, quando possível)
function lerFuncionarios_() {
  const dados = lerAba_('FUNCIONARIOS');
  const lista = [];

  for (let i = 1; i < dados.length; i++) {
    const linha = dados[i];
    if (!linha[0]) continue;

    lista.push({
      linha: i + 1,
      funcionario_id: String(linha[0]),
      empresa_id: String(linha[1]),
      nome: String(linha[2]).trim(),
      matricula: String(linha[3]).trim(),
      setor: String(linha[4]).trim(),
      telefone: String(linha[5]).trim(),
      pode_alterar_quentinha: String(linha[6]).trim().toUpperCase() === 'SIM',
      status: situacaoFuncionario_(linha[7]),
      aprovacao: lerJson_(linha[8])
    });
  }

  return {
    get aba() { return obterAba_('FUNCIONARIOS'); },
    lista: lista
  };
}

function situacaoFuncionario_(valor) {
  const texto = String(valor || '').trim().toUpperCase();
  return SITUACOES_FUNCIONARIO.indexOf(texto) !== -1 ? texto : 'INATIVO';
}

// PREPARAR FUNCIONÁRIO PARA ENVIAR AO NAVEGADOR
function funcionarioParaNavegador_(funcionario) {
  const a = funcionario.aprovacao || null;
  return {
    funcionario_id: funcionario.funcionario_id,
    empresa_id: funcionario.empresa_id,
    nome: funcionario.nome,
    matricula: funcionario.matricula,
    setor: funcionario.setor,
    telefone: funcionario.telefone,
    pode_alterar_quentinha: funcionario.pode_alterar_quentinha,
    status: funcionario.status,
    aprovacao: a ? {
      solicitado_por: a.solicitado_por || '',
      solicitado_em: a.solicitado_em || 0,
      respondido_em: a.respondido_em || 0,
      motivo: a.motivo || ''
    } : null
  };
}

// A coluna "aprovacao" foi criada depois: garante o título na planilha
function garantirColunaAprovacao_(aba) {
  const titulo = aba.getRange(1, COLUNAS_FUNCIONARIOS.APROVACAO).getValues()[0][0];
  if (!titulo) aba.getRange(1, COLUNAS_FUNCIONARIOS.APROVACAO).setValue('aprovacao');
}

// Matrícula não pode se repetir dentro da mesma empresa (recusados não contam)
function conferirMatricula_(lista, empresaId, funcionarioId, matricula) {
  if (!matricula) return;
  const repetida = lista.find(f =>
    f.empresa_id === empresaId &&
    f.funcionario_id !== funcionarioId &&
    f.status !== 'RECUSADO' &&
    f.matricula.toLowerCase() === matricula.toLowerCase()
  );
  if (repetida) {
    throw new Error(
      'A matrícula ' + matricula + ' já pertence a ' + repetida.nome +
      (repetida.status === 'INATIVO' ? ' (funcionário inativo)' : '') +
      (repetida.status === 'PENDENTE' ? ' (aguardando aprovação)' : '') + '.'
    );
  }
}

// LISTAR FUNCIONÁRIOS
// Empresa: somente os próprios. Restaurante: da empresa selecionada.
function listarFuncionarios(token, empresaIdFiltro) {
  const sessao = validarSessao(token);
  let empresaId;

  if (sessao.perfil === 'admin') {
    empresaId = String(empresaIdFiltro || '').trim();
    if (!empresaId) return [];
  } else {
    empresaId = validarUsuarioEmpresa_(token).sessao.empresa_id;
  }

  return funcionariosDaEmpresa_(empresaId);
}

// FUNCIONÁRIOS DE UMA EMPRESA, EM ORDEM ALFABÉTICA
function funcionariosDaEmpresa_(empresaId) {
  return lerFuncionarios_().lista
    .filter(funcionario => funcionario.empresa_id === empresaId)
    .map(funcionarioParaNavegador_)
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

// DADOS ATUALIZADOS DE UM FUNCIONÁRIO (devolvidos depois de cada gravação)
function funcionarioAtualizado_(funcionarioId) {
  const funcionario = lerFuncionarios_().lista.find(f => f.funcionario_id === funcionarioId);
  return funcionario ? funcionarioParaNavegador_(funcionario) : null;
}

// CADASTRAR OU EDITAR FUNCIONÁRIO (somente o restaurante)
function salvarFuncionario(token, dados) {
  const sessao = exigirTela_(token, 'funcionarios');

  if (!dados) {
    throw new Error('Dados do funcionário não informados.');
  }

  const funcionarioId = String(dados.funcionario_id || '').trim();
  const nome = limparTexto_(dados.nome, 120, 'O nome');
  const matricula = limparTexto_(dados.matricula, 30, 'A matrícula');
  const setor = limparTexto_(dados.setor, 60, 'O setor');
  const telefone = validarTelefone_(dados.telefone);
  const podeAlterar = dados.pode_alterar_quentinha === true ||
    String(dados.pode_alterar_quentinha).toUpperCase() === 'SIM';

  if (nome.length < 3) {
    throw new Error('Informe o nome completo do funcionário.');
  }

  return comBloqueio_(() => {
    const funcionarios = lerFuncionarios_();
    let atual = null;
    let empresaId;

    if (funcionarioId) {
      // Na edição, o funcionário continua na mesma empresa
      atual = funcionarios.lista.find(f => f.funcionario_id === funcionarioId);

      if (!atual) {
        throw new Error('Funcionário não encontrado.');
      }

      empresaId = atual.empresa_id;
    } else {
      empresaId = String(dados.empresa_id || '').trim();

      if (!empresaId) {
        throw new Error('Selecione a empresa do funcionário.');
      }

      const empresa = lerEmpresas_().lista.find(e => e.empresa_id === empresaId);

      if (!empresa) {
        throw new Error('Empresa não encontrada.');
      }

      if (empresa.status !== 'ATIVO') {
        throw new Error('Esta empresa está inativa. Reative a empresa antes de cadastrar funcionários.');
      }
    }

    if (atual && (atual.status === 'PENDENTE' || atual.status === 'RECUSADO')) {
      throw new Error('Este funcionário foi solicitado pela empresa. Use "Aprovar" para conferir os dados e liberar.');
    }

    // Setor obrigatório (configuração da empresa), no cadastro novo
    if (!atual && !setor && configDaEmpresaPorId_(empresaId).setor_obrigatorio) {
      throw new Error('Informe o setor do funcionário (ex.: Escritório, Obra, Produção).');
    }

    conferirMatricula_(funcionarios.lista, empresaId, funcionarioId, matricula);

    // NOVO FUNCIONÁRIO
    if (!atual) {
      const novoId = 'FUN-' + Utilities.getUuid();

      funcionarios.aba.appendRow([
        novoId,
        empresaId,
        textoPlanilha_(nome),
        textoPlanilha_(matricula),
        textoPlanilha_(setor),
        textoPlanilha_(telefone),
        podeAlterar ? 'SIM' : 'NAO',
        'ATIVO'
      ]);

      registrarLog_(null, sessao, empresaId, 'CRIAR_FUNCIONARIO',
        'Funcionário cadastrado: ' + nome + ' (' + novoId + ')');

      return {
        sucesso: true,
        mensagem: nome + ' foi cadastrado.',
        funcionario_id: novoId,
        funcionario: funcionarioAtualizado_(novoId)
      };
    }

    // EDIÇÃO
    funcionarios.aba
      .getRange(atual.linha, COLUNAS_FUNCIONARIOS.NOME, 1, 5)
      .setValues([[
        textoPlanilha_(nome),
        textoPlanilha_(matricula),
        textoPlanilha_(setor),
        textoPlanilha_(telefone),
        podeAlterar ? 'SIM' : 'NAO'
      ]]);

    registrarLog_(null, sessao, empresaId, 'EDITAR_FUNCIONARIO',
      'Funcionário atualizado: ' + nome + ' (' + funcionarioId + ')');

    return {
      sucesso: true,
      mensagem: 'Dados de ' + nome + ' atualizados.',
      funcionario_id: funcionarioId,
      funcionario: funcionarioAtualizado_(funcionarioId)
    };
  });
}

// INATIVAR OU REATIVAR FUNCIONÁRIO (somente o restaurante)
// Para apagar de vez, o proprietário usa excluirFuncionario (Limpeza.gs);
// o histórico de pedidos continua nos relatórios.
function alterarStatusFuncionario(token, funcionarioId, ativar) {
  const sessao = exigirTela_(token, 'funcionarios');

  funcionarioId = String(funcionarioId || '').trim();

  if (!funcionarioId) {
    throw new Error('Funcionário não informado.');
  }

  const novoStatus = ativar === true ? 'ATIVO' : 'INATIVO';

  return comBloqueio_(() => {
    const funcionarios = lerFuncionarios_();
    const funcionario = funcionarios.lista.find(f => f.funcionario_id === funcionarioId);

    if (!funcionario) {
      throw new Error('Funcionário não encontrado.');
    }

    if (funcionario.status === 'PENDENTE' || funcionario.status === 'RECUSADO') {
      throw new Error('Este funcionário foi solicitado pela empresa. Use "Aprovar" ou "Recusar".');
    }

    if (funcionario.status === novoStatus) {
      throw new Error('O funcionário já está ' + (ativar ? 'ativo.' : 'inativo.'));
    }

    funcionarios.aba
      .getRange(funcionario.linha, COLUNAS_FUNCIONARIOS.STATUS)
      .setValue(novoStatus);

    registrarLog_(null, sessao, funcionario.empresa_id,
      ativar ? 'REATIVAR_FUNCIONARIO' : 'INATIVAR_FUNCIONARIO',
      'Funcionário ' + funcionario.nome + ' (' + funcionarioId + ') agora está ' + novoStatus);

    return {
      sucesso: true,
      mensagem: ativar
        ? funcionario.nome + ' foi reativado.'
        : funcionario.nome + ' foi inativado.',
      funcionario: funcionarioAtualizado_(funcionarioId)
    };
  });
}

// ================================================================
// SOLICITAÇÕES DAS EMPRESAS
// ================================================================

// A EMPRESA SOLICITA UM FUNCIONÁRIO NOVO
// dados = { nome, matricula, setor, telefone }
function solicitarFuncionario(token, dados) {
  const acesso = validarUsuarioEmpresa_(token);
  const sessao = acesso.sessao;
  const empresaId = sessao.empresa_id;
  const config = configDaEmpresaPorId_(empresaId);

  if (config.cadastro_funcionarios !== 'APROVACAO') {
    throw new Error('O cadastro de funcionários é feito pelo restaurante. Fale com ele para incluir alguém.');
  }

  dados = dados || {};
  const nome = limparTexto_(dados.nome, 120, 'O nome');
  const matricula = limparTexto_(dados.matricula, 30, 'A matrícula');
  const setor = limparTexto_(dados.setor, 60, 'O setor');
  const telefone = validarTelefone_(dados.telefone);

  if (nome.length < 3) throw new Error('Informe o nome completo do funcionário.');
  if (!setor && config.setor_obrigatorio) {
    throw new Error('Informe o setor onde o funcionário trabalha (ex.: Escritório, Obra, Produção).');
  }

  return comBloqueio_(() => {
    const funcionarios = lerFuncionarios_();

    // Mesmo nome já aguardando: evita pedido repetido por duplo clique
    const repetido = funcionarios.lista.find(f =>
      f.empresa_id === empresaId && f.status === 'PENDENTE' &&
      normalizarNome_(f.nome) === normalizarNome_(nome)
    );
    if (repetido) throw new Error(nome + ' já está aguardando a aprovação do restaurante.');

    conferirMatricula_(funcionarios.lista, empresaId, '', matricula);

    const aba = funcionarios.aba;
    garantirColunaAprovacao_(aba);
    const novoId = 'FUN-' + Utilities.getUuid();

    aba.appendRow([
      novoId,
      empresaId,
      textoPlanilha_(nome),
      textoPlanilha_(matricula),
      textoPlanilha_(setor),
      textoPlanilha_(telefone),
      'NAO',
      'PENDENTE',
      JSON.stringify({ solicitado_por: sessao.nome || '', solicitado_em: new Date().getTime() })
    ]);

    marcarPedidosAlterados_();
    registrarLog_(null, sessao, empresaId, 'SOLICITAR_FUNCIONARIO',
      'Solicitou o cadastro de ' + nome + (setor ? ' (' + setor + ')' : '') + ' (' + novoId + ')');

    return {
      sucesso: true,
      mensagem: 'Pedido enviado! ' + nome + ' aparece nos pedidos assim que o restaurante aprovar.',
      funcionario: funcionarioAtualizado_(novoId)
    };
  });
}

// A EMPRESA DESISTE DE UMA SOLICITAÇÃO (ou tira da lista uma recusada)
function cancelarSolicitacaoFuncionario(token, funcionarioId) {
  const sessao = validarUsuarioEmpresa_(token).sessao;
  funcionarioId = String(funcionarioId || '').trim();

  return comBloqueio_(() => {
    const funcionarios = lerFuncionarios_();
    const funcionario = funcionarios.lista.find(f => f.funcionario_id === funcionarioId && f.empresa_id === sessao.empresa_id);

    if (!funcionario) throw new Error('Solicitação não encontrada.');
    if (funcionario.status !== 'PENDENTE' && funcionario.status !== 'RECUSADO') {
      throw new Error('Este funcionário já foi aprovado. Para desligá-lo, fale com o restaurante.');
    }

    funcionarios.aba.deleteRow(funcionario.linha);
    marcarPedidosAlterados_();
    registrarLog_(null, sessao, sessao.empresa_id, 'CANCELAR_SOLICITACAO_FUNCIONARIO',
      (funcionario.status === 'PENDENTE' ? 'Desistiu do cadastro de ' : 'Removeu a solicitação recusada de ') +
      funcionario.nome + ' (' + funcionarioId + ')');

    return {
      sucesso: true,
      mensagem: funcionario.status === 'PENDENTE' ? 'Solicitação cancelada.' : 'Solicitação removida.',
      funcionario_id: funcionarioId
    };
  });
}

// SOLICITAÇÕES AGUARDANDO O RESTAURANTE (todas as empresas)
function listarSolicitacoesFuncionarios(token) {
  exigirTela_(token, 'funcionarios');
  return solicitacoesPendentes_();
}

function solicitacoesPendentes_() {
  const empresas = {};
  lerEmpresas_().lista.forEach(e => { empresas[e.empresa_id] = e; });

  return lerFuncionarios_().lista
    .filter(f => f.status === 'PENDENTE' && empresas[f.empresa_id] && empresas[f.empresa_id].status === 'ATIVO')
    .map(f => Object.assign(funcionarioParaNavegador_(f), { nome_empresa: empresas[f.empresa_id].nome_empresa }))
    .sort((a, b) => (a.aprovacao ? a.aprovacao.solicitado_em : 0) - (b.aprovacao ? b.aprovacao.solicitado_em : 0));
}

// O RESTAURANTE APROVA OU RECUSA
// Aprovar: dados = { nome, matricula, setor, telefone, pode_alterar_quentinha } (pode corrigir os dados)
// Recusar: dados = { motivo }
function responderSolicitacaoFuncionario(token, funcionarioId, aprovar, dados) {
  const sessao = exigirTela_(token, 'funcionarios');
  funcionarioId = String(funcionarioId || '').trim();
  dados = dados || {};

  return comBloqueio_(() => {
    const funcionarios = lerFuncionarios_();
    const funcionario = funcionarios.lista.find(f => f.funcionario_id === funcionarioId);

    if (!funcionario) throw new Error('Solicitação não encontrada. A empresa pode ter desistido.');
    if (funcionario.status !== 'PENDENTE' && !(aprovar === true && funcionario.status === 'RECUSADO')) {
      throw new Error('Esta solicitação já foi respondida.');
    }

    const aba = funcionarios.aba;
    garantirColunaAprovacao_(aba);
    const aprovacao = Object.assign({}, funcionario.aprovacao || {}, {
      respondido_por: sessao.nome || '',
      respondido_em: new Date().getTime()
    });

    if (aprovar !== true) {
      aprovacao.motivo = limparTexto_(dados.motivo, 200, 'O motivo');
      aba.getRange(funcionario.linha, COLUNAS_FUNCIONARIOS.STATUS, 1, 2).setValues([['RECUSADO', JSON.stringify(aprovacao)]]);
      marcarPedidosAlterados_();
      registrarLog_(null, sessao, funcionario.empresa_id, 'RECUSAR_FUNCIONARIO',
        'Recusou o cadastro de ' + funcionario.nome + (aprovacao.motivo ? ': ' + aprovacao.motivo : '') + ' (' + funcionarioId + ')');
      return {
        sucesso: true,
        mensagem: 'Solicitação de ' + funcionario.nome + ' recusada.',
        funcionario: funcionarioAtualizado_(funcionarioId)
      };
    }

    const nome = limparTexto_(dados.nome !== undefined ? dados.nome : funcionario.nome, 120, 'O nome');
    const matricula = limparTexto_(dados.matricula !== undefined ? dados.matricula : funcionario.matricula, 30, 'A matrícula');
    const setor = limparTexto_(dados.setor !== undefined ? dados.setor : funcionario.setor, 60, 'O setor');
    const telefone = validarTelefone_(dados.telefone !== undefined ? dados.telefone : funcionario.telefone);
    const podeAlterar = dados.pode_alterar_quentinha === true || String(dados.pode_alterar_quentinha).toUpperCase() === 'SIM';

    if (nome.length < 3) throw new Error('Informe o nome completo do funcionário.');
    if (!setor && configDaEmpresaPorId_(funcionario.empresa_id).setor_obrigatorio) {
      throw new Error('Informe o setor do funcionário.');
    }
    conferirMatricula_(funcionarios.lista, funcionario.empresa_id, funcionarioId, matricula);

    delete aprovacao.motivo;
    aba.getRange(funcionario.linha, COLUNAS_FUNCIONARIOS.NOME, 1, 7).setValues([[
      textoPlanilha_(nome),
      textoPlanilha_(matricula),
      textoPlanilha_(setor),
      textoPlanilha_(telefone),
      podeAlterar ? 'SIM' : 'NAO',
      'ATIVO',
      JSON.stringify(aprovacao)
    ]]);

    marcarPedidosAlterados_();
    registrarLog_(null, sessao, funcionario.empresa_id, 'APROVAR_FUNCIONARIO',
      'Aprovou o cadastro de ' + nome + (podeAlterar ? ' (pode personalizar)' : '') + ' (' + funcionarioId + ')');

    return {
      sucesso: true,
      mensagem: nome + ' foi aprovado e já pode entrar nos pedidos.',
      funcionario: funcionarioAtualizado_(funcionarioId)
    };
  });
}
