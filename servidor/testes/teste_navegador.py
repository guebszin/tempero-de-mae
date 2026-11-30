# Teste do servidor Node no navegador: login, telas, modo teste, convite e pedido.
# Uso: com o servidor rodando (PORT=3999), python3 teste_navegador.py
import asyncio, os, re
from playwright.async_api import async_playwright
BASE=os.environ.get('BASE','http://localhost:3999/tempero-de-mae')
erros=[]
def ok(c,t):
    print(('OK   ' if c else 'FALHA ')+t)
    if not c: erros.append(t)
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx=await b.new_context(viewport={'width':1366,'height':860}, locale='pt-BR')
    pg=await ctx.new_page(); falhas=[]
    pg.on('pageerror', lambda e: falhas.append(str(e)))
    pg.on('console', lambda m: falhas.append(m.text) if m.type=='error' else None)
    await pg.goto(BASE); await pg.wait_for_selector('#telaLogin:not([hidden])', timeout=20000)
    ok(True,'tela de login abre')
    await pg.fill('#loginEmail','dono@exemplo.com'); await pg.fill('#loginSenha','SenhaForte123')
    await pg.click('#telaLogin .botao-entrar'); await pg.wait_for_selector('#app:not([hidden])', timeout=20000)
    ok(True,'restaurante entra')
    await pg.wait_for_selector('.tutorial', timeout=5000)
    ok(True,'tutorial abre no primeiro acesso do restaurante')
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(600)
    telas=await pg.evaluate("itensDoMenu().filter(i=>i.id&&!i.grupo).map(i=>i.id)")
    for t in telas:
        await pg.evaluate("irPara(%r)"%t); await pg.wait_for_timeout(1500)
        vis=await pg.evaluate("estado.telaAtual===%r && !document.querySelector('.aviso.erro, .toast.erro')"%t)
        ok(vis,'tela '+t)
    await pg.screenshot(path='/tmp/srv_admin.png')
    # Empresa nova pela tela (API) e convite
    r=await pg.evaluate("api('criarEmpresa', estado.token, {nome:'Beta Ltda',responsavel:'João',email:'j@x.com',login:'beta',cnpj:'',endereco:'Rua B'})")
    link=r['convite']['link']; ok(link.startswith(BASE+'?convite='), 'link do convite aponta para o servidor novo')
    # Modo teste
    await pg.evaluate("api('entrarModoTeste', estado.token).then(function(x){ trocarModo(x,'ok'); })"); await pg.wait_for_timeout(4000)
    ok(await pg.evaluate("!!estado.usuario.modo_teste"), 'entra no modo teste')
    emp=await pg.evaluate("api('listarEmpresasParaSimular', estado.token)")
    ok(len(emp)>=1, 'modo teste tem empresas fictícias (%d)'%len(emp))
    await pg.evaluate("api('sairModoTeste', estado.token).then(function(x){ trocarModo(x,'ok'); })"); await pg.wait_for_timeout(4000)
    ok(not await pg.evaluate("!!estado.usuario.modo_teste"), 'sai do modo teste')
    # Convite em outro navegador
    ctx2=await b.new_context(viewport={'width':390,'height':844}, locale='pt-BR', is_mobile=True, has_touch=True)
    p2=await ctx2.new_page(); p2.on('pageerror', lambda e: falhas.append(str(e)))
    await p2.goto(link); await p2.wait_for_selector('#formConvite:not([hidden])', timeout=20000)
    await p2.fill('#conviteSenha','abc12345'); await p2.fill('#conviteConfirmacao','abc12345')
    await p2.click('#formConvite button[type=submit]'); await p2.wait_for_selector('#app:not([hidden])', timeout=20000)
    ok(await p2.evaluate("estado.usuario.perfil")=='empresa', 'empresa entra pelo convite (celular)')
    await p2.wait_for_selector('.tutorial', timeout=9000); ok(await p2.evaluate("document.getElementById('toasts').children.length")==0,'tutorial abre no primeiro acesso da empresa, depois do aviso "Senha criada"')
    ok('?convite' not in p2.url, 'endereço limpo depois do convite')
    await p2.screenshot(path='/tmp/srv_empresa.png')
    await ctx2.close()
    # Recarregar mantém a sessão
    await pg.reload(); await pg.wait_for_selector('#app:not([hidden])', timeout=20000); ok(True,'recarregar mantém a sessão')
    ok(not falhas, 'sem erros no navegador '+str(falhas[:3]))
    await b.close()
  print('ERROS:', erros or 'nenhum')
asyncio.run(main())
