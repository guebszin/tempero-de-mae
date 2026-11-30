# Versão 37: modo teste para administradores liberados em Acessos
import asyncio, os, json
from playwright.async_api import async_playwright
erros=[]
SRV="document.getElementById('servidor').contentWindow"
def chamar(js): return "(function(w){w.__novaExecucao();"+js+"})("+SRV+")"
ADM="const tk=w.autenticarUsuario('admin@rest.com','senhaadmin12345').token; w.__novaExecucao();"
os.makedirs('v37', exist_ok=True)
def ok(c,t):
    print(('OK   ' if c else 'FALHA ')+t)
    if not c: erros.append('FALHA '+t)
def tenta(js): return "try{"+js+";return 'sem erro'}catch(e){return e.message}"
async def entrar(pg,u,s):
    await pg.fill('#loginEmail',u); await pg.fill('#loginSenha',s)
    await pg.evaluate("(function(c){if(c&&c.checked)c.click();})(document.querySelector('#formLogin input[type=checkbox]'))")
    await pg.click('#formLogin button[type=submit]')
    await pg.wait_for_selector('#app:not([hidden])'); await pg.wait_for_timeout(800)
async def sair(pg):
    await pg.evaluate("sair()"); await pg.wait_for_selector('#telaLogin:not([hidden])'); await pg.wait_for_timeout(300)
async def menu_teste_visivel(pg): return await pg.evaluate("[...document.querySelectorAll('[data-acao=\"modo-teste\"]')].some(b=>!b.hidden)")

async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx=await b.new_context(viewport={'width':1440,'height':900}, timezone_id='America/Sao_Paulo', locale='pt-BR')
        pg=await ctx.new_page()
        pg.on('pageerror', lambda e: erros.append('PAGEERROR '+str(e)))
        pg.on('console', lambda m: erros.append(m.text) if m.type=='error' and 'Failed to load' not in m.text else None)
        await pg.goto('http://localhost:8765/index.html'); await pg.evaluate("localStorage.clear()")
        await pg.goto('http://localhost:8765/index.html'); await pg.wait_for_selector('#telaLogin:not([hidden])')
        todas=['dashboard','empresas','precos','funcionarios','cardapios','pedidos','cobrancas','relatorios']
        perm_com={'telas':{t:(t in ('pedidos','cardapios')) for t in todas},'funcoes':{'modo_teste':True}}
        perm_sem={'telas':{t:(t=='pedidos') for t in todas},'funcoes':{}}
        await pg.evaluate(chamar(ADM+"w.criarAdministrador(tk,{nome:'Joana Vendas',email:'joana@x.com',senha:'abc12345',permissoes:%s}); w.__novaExecucao(); w.criarAdministrador(tk,{nome:'Pedro Caixa',email:'pedro@x.com',senha:'abc12345',permissoes:%s}); return 1;"%(json.dumps(perm_com),json.dumps(perm_sem))))

        # ===== Acessos: a opção aparece e grava =====
        await entrar(pg,'admin@rest.com','senhaadmin12345')
        ok(await menu_teste_visivel(pg), 'proprietário continua com o modo teste')
        await pg.evaluate("irPara('acessos')"); await pg.wait_for_timeout(1500)
        txt=await pg.inner_text('#listaAdministradores')
        ok('modo teste' in txt, 'lista de acessos mostra quem tem "modo teste"')
        await pg.click("#listaAdministradores .lista-linha:has-text('Pedro') button:has-text('Editar')")
        await pg.wait_for_selector('#modal [name=funcao_modo_teste]')
        ok(not await pg.is_checked('#modal [name=funcao_modo_teste]'), 'Pedro começa sem modo teste')
        await pg.screenshot(path='v37/01_acessos.png')
        await pg.click('#modal [data-cancelar]'); await pg.wait_for_timeout(400)
        await sair(pg)

        # ===== Sem permissão =====
        await entrar(pg,'adm.pedro','abc12345')
        ok(not await menu_teste_visivel(pg), 'sem a função: "Entrar no modo teste" não aparece')
        r=await pg.evaluate("api('entrarModoTeste', estado.token).then(()=> 'entrou', e=>e.message)")
        ok(r!='entrou', 'sem a função: o servidor não deixa entrar')
        await sair(pg)

        # ===== Com permissão =====
        await entrar(pg,'adm.joana','abc12345')
        ok(await menu_teste_visivel(pg), 'com a função: "Entrar no modo teste" aparece')
        await pg.evaluate("api('entrarModoTeste', estado.token).then(function(x){ trocarModo(x,'ok'); })")
        await pg.wait_for_function("estado.usuario && estado.usuario.modo_teste", timeout=30000); await pg.wait_for_timeout(1500)
        ok(await pg.is_visible('#faixaTeste'), 'Joana entra no modo teste')
        menu=await pg.evaluate("itensDoMenu().filter(i=>i.id&&!i.grupo).map(i=>i.id)")
        ok('pedidos' in menu and 'cardapios' in menu and 'empresas' not in menu and 'configuracoes' not in menu and 'acessos' not in menu,
           'no teste ela continua só com as abas liberadas (%s)'%', '.join(menu))
        ok(not await pg.evaluate("estado.usuario.proprietario"), 'no teste ela não vira proprietária')
        r=await pg.evaluate("api('obterConfiguracoes', estado.token).then(()=> 'abriu', e=>e.message)")
        ok(r!='abriu', 'no teste ela não abre as configurações do proprietário')
        ok(await pg.is_visible('#botaoVerComoEmpresa'), '"Ver como empresa" disponível para ela')
        await pg.screenshot(path='v37/02_joana_teste.png')
        emp=await pg.evaluate("api('listarEmpresasParaSimular', estado.token)")
        ok(len(emp)>=3, 'vê as empresas fictícias para simular')

        # Proprietário entra no teste ao mesmo tempo: bancos separados
        tj=await pg.evaluate("estado.token")
        r=await pg.evaluate(chamar(ADM+"const t=w.entrarModoTeste(tk).token; return t;"))
        props=await pg.evaluate(chamar("return Object.keys(w.PropertiesService.getScriptProperties().getProperties()).filter(k=>k.indexOf('PLANILHA_TESTE_ID_')===0).length;"))
        ok(props==2, 'cada um tem a própria planilha de teste (%d)'%props)
        n=await pg.evaluate(chamar("return w.listarEmpresasParaSimular(%s).length;"%json.dumps(tj)))
        ok(n>=3, 'o teste da Joana continua com o dono também no teste')
        await pg.evaluate(chamar("w.sairModoTeste(%s); return 1;"%json.dumps(r)))
        n=await pg.evaluate(chamar("return w.listarEmpresasParaSimular(%s).length;"%json.dumps(tj)))
        ok(n>=3, 'o dono saiu do teste e o da Joana não foi apagado')

        r=await pg.evaluate(chamar("const e=w.listarEmpresasParaSimular(%s)[0]; w.__novaExecucao(); const v=w.verComoEmpresa(%s,e.empresa_id); w.__novaExecucao(); const p=w.obterPedidoEmpresa(v.token); w.__novaExecucao(); const volta=w.voltarParaRestaurante(v.token); return [v.usuario.perfil, !!p, volta.usuario.perfil, volta.usuario.proprietario];"%(json.dumps(tj),json.dumps(tj))))
        ok(r==['empresa',True,'admin',False], 'Joana usa "Ver como empresa" e volta ao restaurante')

        # Joana sai do teste e volta ao real com as mesmas abas
        await pg.evaluate("api('sairModoTeste', estado.token).then(function(x){ trocarModo(x,'ok'); })")
        await pg.wait_for_function("estado.usuario && !estado.usuario.modo_teste", timeout=30000)
        ok(await pg.evaluate("itensDoMenu().some(i=>i.id==='pedidos') && !itensDoMenu().some(i=>i.id==='empresas')"), 'de volta ao real com as mesmas permissões')

        # Proprietário tira a permissão: ela perde o modo teste na hora
        r=await pg.evaluate(chamar(ADM+"const u=w.lerUsuarios_().lista.find(x=>x.nome==='Joana Vendas'); return w.editarAdministrador(tk,{usuario_id:u.usuario_id,nome:u.nome,login:u.login,email:u.email,permissoes:{telas:{pedidos:true,cardapios:true},funcoes:{modo_teste:false}}}).sucesso;"))
        r=await pg.evaluate("api('entrarModoTeste', estado.token).then(()=> 'entrou', e=>e.message)")
        ok(r!='entrou', 'sem a permissão, não entra mais')
        await b.close()
    print('ERROS:', erros or 'nenhum')
asyncio.run(main())
