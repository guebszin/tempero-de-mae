# Versão 36: a empresa solicita funcionários novos e o restaurante aprova
import asyncio, os, json
from playwright.async_api import async_playwright
erros=[]
SRV="document.getElementById('servidor').contentWindow"
def chamar(js): return "(function(w){w.__novaExecucao();"+js+"})("+SRV+")"
ADM="const tk=w.autenticarUsuario('admin@rest.com','senhaadmin12345').token; w.__novaExecucao();"
EMP="const te=w.autenticarUsuario('alfa@x.com','abc123').token; w.__novaExecucao();"
os.makedirs('v36', exist_ok=True)
def ok(c,t):
    print(('OK   ' if c else 'FALHA ')+t)
    if not c: erros.append('FALHA '+t)
def tenta(js): return "try{"+js+";return 'sem erro'}catch(e){return e.message}"
async def entrar(pg,u,s):
    await pg.fill('#loginEmail',u); await pg.fill('#loginSenha',s)
    await pg.evaluate("(function(c){if(c&&c.checked)c.click();})(document.querySelector('#formLogin input[type=checkbox]'))")
    await pg.click('#formLogin button[type=submit]')
    await pg.wait_for_selector('#app:not([hidden])'); await pg.wait_for_timeout(700)
async def sair(pg):
    await pg.evaluate("sair()"); await pg.wait_for_selector('#telaLogin:not([hidden])'); await pg.wait_for_timeout(300)

async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx=await b.new_context(viewport={'width':1440,'height':900}, timezone_id='America/Sao_Paulo', locale='pt-BR')
        pg=await ctx.new_page()
        pg.on('pageerror', lambda e: erros.append('PAGEERROR '+str(e)))
        pg.on('console', lambda m: erros.append(m.text) if m.type=='error' and 'Failed to load' not in m.text else None)
        await pg.goto('http://localhost:8765/index.html'); await pg.evaluate("localStorage.clear()")
        await pg.goto('http://localhost:8765/index.html'); await pg.wait_for_selector('#telaLogin:not([hidden])')
        await pg.evaluate(chamar(ADM+"w.criarEmpresa(tk,{nome:'Alfa Ltda',email:'alfa@x.com',senha:'abc123',cnpj:'',endereco:'Rua A'}); return 1;"))

        # ===== Empresa solicita =====
        await entrar(pg,'alfa@x.com','abc123')
        await pg.evaluate("irPara('funcionarios-empresa')"); await pg.wait_for_timeout(1200)
        ok(await pg.is_visible('#botaoSolicitarFuncionario'), 'empresa vê "Novo funcionário" (padrão: empresa solicita)')
        await pg.click('#botaoSolicitarFuncionario'); await pg.wait_for_selector('#modal form input[name=nome]', timeout=5000)
        ok(await pg.locator('#modal [name=pode_alterar_quentinha]').count()==0, 'formulário da empresa não tem "pode personalizar"')
        await pg.fill('#modal [name=nome]','João Pereira da Silva'); await pg.fill('#modal [name=matricula]','777')
        await pg.click('#modal [data-enviar]'); await pg.wait_for_timeout(600)
        ok('setor' in (await pg.inner_text('#modal [data-erro]')).lower(), 'sem setor não envia (setor obrigatório)')
        await pg.fill('#modal [name=setor]','Escritório'); await pg.click('#modal [data-enviar]'); await pg.wait_for_timeout(1500)
        ok(await pg.locator('#modal form').count()==0 or await pg.is_hidden('#modal'), 'solicitação enviada')
        txt=await pg.inner_text('#solicitacoesEmpresa')
        ok('aguardando aprovação' in txt.lower() and 'João Pereira' in txt, 'aparece "aguardando aprovação" para a empresa')
        ok('João' not in await pg.inner_text('#listaFuncionarios'), 'ainda não entra na lista de ativos')
        await pg.screenshot(path='v36/01_empresa_solicitou.png')
        r=await pg.evaluate(chamar(EMP+"return w.obterPedidoEmpresa(te).funcionarios.length;"))
        ok(r==0, 'funcionário pendente não aparece no pedido')
        r=await pg.evaluate(chamar(EMP+"const f=w.lerFuncionarios_().lista[0]; return [f.status,f.pode_alterar_quentinha];"))
        ok(r==['PENDENTE',False], 'gravado como PENDENTE e sem personalizar')
        r=await pg.evaluate(chamar(EMP+tenta("w.solicitarFuncionario(te,{nome:'Maria Souza',setor:'Obra',pode_alterar_quentinha:true})")))
        r2=await pg.evaluate(chamar("return w.lerFuncionarios_().lista.find(f=>f.nome==='Maria Souza').pode_alterar_quentinha;"))
        ok(r=='sem erro' and r2==False, 'empresa não consegue marcar "pode personalizar"')
        r=await pg.evaluate(chamar(EMP+tenta("w.solicitarFuncionario(te,{nome:'Maria Souza',setor:'Obra'})")))
        ok('aguardando' in r, 'não deixa pedir a mesma pessoa duas vezes')
        r=await pg.evaluate(chamar(EMP+tenta("w.salvarFuncionario(te,{nome:'Hacker',empresa_id:'x',pode_alterar_quentinha:true})")))
        ok(r!='sem erro', 'empresa não usa o cadastro direto do restaurante')
        await sair(pg)

        # ===== Restaurante aprova =====
        await entrar(pg,'admin@rest.com','senhaadmin12345'); await pg.wait_for_timeout(1500)
        alertas=await pg.inner_text('#alertasAdmin')
        ok('aguardam sua aprovação' in alertas and 'Alfa Ltda' in alertas, 'Início do restaurante avisa (2 aguardando)')
        await pg.click("#alertasAdmin button:has-text('Ver solicitações')"); await pg.wait_for_timeout(1500)
        card=await pg.inner_text('#solicitacoesFuncionariosAdmin')
        ok('2 funcionários aguardando' in card and 'João Pereira' in card and 'Escritório' in card, 'tela Funcionários mostra as solicitações')
        await pg.screenshot(path='v36/02_restaurante_solicitacoes.png')
        r=await pg.evaluate(chamar(ADM+"const f=w.lerFuncionarios_().lista.find(x=>x.nome==='Maria Souza'); "+tenta("w.alterarStatusFuncionario(tk,f.funcionario_id,true)")))
        ok('Aprovar' in r, 'não dá para "reativar" uma solicitação')
        await pg.click("#solicitacoesFuncionariosAdmin .lista-linha:has-text('João') button:has-text('Aprovar')")
        await pg.wait_for_selector('#modal form [name=pode_alterar_quentinha]')
        ok(await pg.input_value('#modal [name=setor]')=='Escritório' and 'Solicitado pela empresa' in await pg.inner_text('#modal'), 'aprovação mostra os dados pedidos')
        await pg.check('#modal [name=pode_alterar_quentinha]'); await pg.click('#modal [data-enviar]'); await pg.wait_for_timeout(1500)
        r=await pg.evaluate(chamar("const f=w.lerFuncionarios_().lista.find(x=>x.nome==='João Pereira da Silva'); return [f.status,f.pode_alterar_quentinha,!!f.aprovacao.respondido_em];"))
        ok(r==['ATIVO',True,True], 'aprovado: ativo e o restaurante marcou "pode personalizar"')
        ok('1 funcionário aguardando' in await pg.inner_text('#solicitacoesFuncionariosAdmin'), 'some da lista de solicitações')
        # Recusar a Maria
        await pg.click("#solicitacoesFuncionariosAdmin .lista-linha:has-text('Maria') button:has-text('Recusar')")
        await pg.wait_for_selector('#modal input'); await pg.fill('#modal input','Já trabalha em outra empresa')
        await pg.click("#modal button:has-text('Recusar')"); await pg.wait_for_timeout(1500)
        ok(await pg.inner_text('#solicitacoesFuncionariosAdmin')=='', 'sem solicitações pendentes')
        r=await pg.evaluate(chamar("return w.lerFuncionarios_().lista.find(x=>x.nome==='Maria Souza').status;"))
        ok(r=='RECUSADO', 'recusada fica como RECUSADO')
        r=await pg.evaluate(chamar(ADM+"const e=w.lerEmpresas_().lista[0]; "+tenta("w.salvarFuncionario(tk,{nome:'Sem Setor Teste',empresa_id:e.empresa_id})")))
        ok('setor' in r.lower(), 'restaurante também precisa informar o setor (configuração)')
        r=await pg.evaluate(chamar(EMP+"return w.obterPedidoEmpresa(te).funcionarios.map(f=>f.nome);"))
        ok(r==['João Pereira da Silva'], 'aprovado entra no pedido da empresa')
        await sair(pg)

        # ===== Empresa vê a recusa =====
        await entrar(pg,'alfa@x.com','abc123')
        await pg.evaluate("irPara('funcionarios-empresa')"); await pg.wait_for_timeout(1500)
        txt=await pg.inner_text('#solicitacoesEmpresa')
        ok('Recusado' in txt and 'Já trabalha em outra empresa' in txt, 'empresa vê a recusa e o motivo')
        ok('João Pereira' in await pg.inner_text('#listaFuncionarios'), 'aprovado aparece na lista da empresa')
        await pg.screenshot(path='v36/03_empresa_recusa.png')
        await pg.click("#solicitacoesEmpresa button:has-text('Remover')"); await pg.wait_for_selector('#confirmacaoFundo:not([hidden])')
        await pg.click('#confirmacaoOk'); await pg.wait_for_timeout(1500)
        ok(await pg.inner_text('#solicitacoesEmpresa')=='', 'empresa remove a solicitação recusada')
        await sair(pg)

        # ===== Configuração: só o restaurante cadastra; setor opcional =====
        await pg.evaluate(chamar(ADM+"const e=w.lerEmpresas_().lista[0]; return w.salvarConfigEmpresa(tk,e.empresa_id,{escolha:'TODOS',mostrar_precos:true,cobrancas:true,avulsas:true,cadastro_funcionarios:'RESTAURANTE',setor_obrigatorio:false}).sucesso;"))
        r=await pg.evaluate(chamar(EMP+tenta("w.solicitarFuncionario(te,{nome:'Carlos Lima',setor:'Obra'})")))
        ok('restaurante' in r, 'com "só o restaurante cadastra", a empresa não solicita')
        r=await pg.evaluate(chamar(ADM+"const e=w.lerEmpresas_().lista[0]; "+tenta("w.salvarFuncionario(tk,{nome:'Sem Setor Teste',empresa_id:e.empresa_id})")))
        ok(r=='sem erro', 'setor opcional: restaurante cadastra sem setor')
        await entrar(pg,'alfa@x.com','abc123')
        await pg.evaluate("irPara('funcionarios-empresa')"); await pg.wait_for_timeout(1200)
        ok(await pg.is_hidden('#botaoSolicitarFuncionario'), 'botão some para a empresa')
        await sair(pg)

        # Tela de configurações mostra as opções novas
        await entrar(pg,'admin@rest.com','senhaadmin12345')
        await pg.evaluate("irPara('configuracoes')"); await pg.wait_for_timeout(1500)
        await pg.click("button:has-text('Editar padrão')"); await pg.wait_for_selector('#modal [name=cadastro_funcionarios]')
        ok(await pg.input_value('#modal [name=cadastro_funcionarios]')=='APROVACAO' and await pg.is_checked('#modal [name=setor_obrigatorio]'), 'padrão: empresa solicita e setor obrigatório')
        await pg.screenshot(path='v36/04_configuracao.png')
        await b.close()
    print('ERROS:', erros or 'nenhum')
asyncio.run(main())
