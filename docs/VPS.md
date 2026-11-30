# Publicar numa VPS (ex.: Hostinger KVM)

Tudo fica dentro da VPS: o servidor do sistema (Node.js), o banco (PostgreSQL), o HTTPS (Caddy, com certificado grátis automático) e o backup diário. Não precisa de Render nem de Supabase.

## 1. Contratar e preparar
- VPS com **Ubuntu 24.04** (na Hostinger: plano KVM 1 ou KVM 2 já sobra para começar).
- Anote o **IP** e a **senha de root** que aparecem no painel.
- Domínio (recomendado, para ter HTTPS): no painel do domínio, crie um registro **A** apontando para o IP da VPS. Ex.: `pedidos.temperodemae.com.br → 123.45.67.89`.

## 2. Copiar o sistema para a VPS
1. No GitHub: **Settings → Developer settings → Fine-grained tokens → Generate new token**, com acesso só ao repositório `tempero-de-mae` e permissão **Contents: Read-only**. Copie o token.
2. Entre na VPS (no painel da Hostinger há o "Terminal do navegador", ou pelo computador: `ssh root@IP-DA-VPS`) e rode:
```
apt-get update && apt-get install -y git
git clone https://SEU-TOKEN@github.com/guebszin/tempero-de-mae.git /opt/tempero-de-mae
```

## 3. Instalar (um comando)
Com domínio:
```
bash /opt/tempero-de-mae/servidor/vps/instalar.sh pedidos.temperodemae.com.br
```
Sem domínio (só para testar, sem HTTPS):
```
bash /opt/tempero-de-mae/servidor/vps/instalar.sh
```
No fim aparece o endereço do sistema.

**Sem domínio:** o sistema abre pelo IP (`http://IP-DA-VPS/tempero-de-mae`), mas sem o cadeado: as senhas trafegam sem criptografia e o navegador mostra "Não seguro". Serve para testar e configurar; antes de as empresas começarem a usar, registre um domínio e rode o mesmo comando com ele — o script troca para HTTPS e atualiza os links de convite. O script instala Node.js 22, PostgreSQL, Caddy, cria o serviço `tempero-de-mae` (liga sozinho e reinicia se cair), backup diário em `/var/backups/tempero` (14 dias) e o firewall (só SSH, 80 e 443). As senhas geradas ficam em `/etc/tempero-de-mae.env`.

## 4. Trazer os dados da planilha
A `CHAVE_ADMIN` está em `/etc/tempero-de-mae.env`. A planilha é enviada pelo `servidor/migracao/Exportar.gs` (copiado para o editor do Apps Script só na hora), com `EXPORTAR_URL` = endereço da VPS e `EXPORTAR_CHAVE` = `CHAVE_ADMIN`.

## Dia a dia
| Para… | Comando (na VPS) |
|---|---|
| Atualizar com a versão do GitHub | `bash /opt/tempero-de-mae/servidor/vps/atualizar.sh` |
| Ver se está rodando | `systemctl status tempero-de-mae` |
| Ver erros | `journalctl -u tempero-de-mae -n 100` |
| Reiniciar | `systemctl restart tempero-de-mae` |
| Backups | `ls /var/backups/tempero` |
| Restaurar um backup | `sudo -u postgres pg_restore -c -d tempero /var/backups/tempero/ARQUIVO.dump` e reiniciar |

Vale também ligar o backup automático da própria Hostinger (cópia da VPS inteira), para ter uma cópia fora do servidor.
