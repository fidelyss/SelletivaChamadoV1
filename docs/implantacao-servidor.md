# Implantação no servidor da Selletiva

Este guia leva o sistema da homologação até a produção: servidor, Microsoft 365, certificado, primeiro deploy, backup e atualização.

## 0. Pré-requisitos (pedir antes)

| Item | Com quem | Observação |
|---|---|---|
| Caixa compartilhada `chamados.ti@…` | Admin do M365 (Paulina, em produção) | Para testes pode ser `chamados.ti.teste@…`. Caixa compartilhada não consome licença. |
| App Registration no Entra ID | Admin do M365 | Detalhes na seção 2. |
| Nome DNS interno, ex.: `chamados.seudominio.com.br` | Infra | Deve apontar para o servidor. |
| Certificado HTTPS para esse nome | Infra | O login Microsoft exige HTTPS. |
| Chave da API da Anthropic | Gestor | Opcional. Sem ela, o assistente usa a heurística local. |

---

## 1. Servidor (Windows Server + Docker)

> **Importante:** o **Docker Desktop não é suportado em Windows Server**. Ele só roda em Windows 10/11. No Windows Server, use uma das opções abaixo.

### Opção A (recomendada): VM Linux no Hyper-V

É a forma mais estável. A VM tem IP próprio na rede, sobe sozinha com o servidor e o Docker roda de forma nativa.

1. No Hyper-V, crie uma VM **Ubuntu Server 24.04 LTS** com 2 vCPU, 4 GB de RAM, 60 GB de disco e rede externa (IP fixo ou reserva DHCP).
2. Na VM, instale o Docker Engine seguindo o guia oficial: https://docs.docker.com/engine/install/ubuntu/
3. Habilite o serviço para subir no boot: `sudo systemctl enable docker`.
4. Marque a VM para iniciar automaticamente com o host: **Ações de início automático → Sempre iniciar**.

### Opção B: WSL2 no próprio Windows Server

Funciona no Windows Server 2022 ou 2025, mas dá mais trabalho para manter.

- Instale com `wsl --install -d Ubuntu-24.04` e instale o Docker Engine dentro dele.
- Habilite o systemd em `/etc/wsl.conf`.
- Crie uma tarefa no **Agendador de Tarefas**, disparada no boot, que inicie a distro.
- Exponha as portas 80/443 para a rede. Use o `networkingMode=mirrored` do WSL quando suportado, ou `netsh interface portproxy`.

---

## 2. Microsoft Entra ID (login + caixa de e-mail)

Faça no portal **entra.microsoft.com**, em **Registros de aplicativo → Novo registro**:

1. Preencha:
   - **Nome:** Selletiva Chamados
   - **Tipos de conta:** somente este diretório (single tenant)
   - **URI de redirecionamento (Web):** `https://chamados.seudominio.com.br/api/auth/microsoft/callback`
   - Para desenvolvimento, acrescente também `http://localhost:3333/api/auth/microsoft/callback`.
2. Anote o **ID do aplicativo (cliente)** e o **ID do diretório (locatário)**. Eles vão em `ENTRA_CLIENT_ID` e `ENTRA_TENANT_ID`.
3. Em **Certificados e segredos → Novo segredo do cliente**, gere o valor de `ENTRA_CLIENT_SECRET`. Anote a data de expiração e crie um lembrete para renovar.
4. Em **Permissões de API → Microsoft Graph**, adicione:
   - **Delegadas:** `openid`, `profile`, `email` e `User.Read`. São usadas no login.
   - **Aplicativo:** `User.Read.All`, para ler o departamento do remetente.
   - Clique em **Conceder consentimento do administrador**.
5. **Acesso à caixa, restrito só à caixa de chamados.** Use o **RBAC for Applications** do Exchange Online. Assim o app **não** ganha acesso a todas as caixas da empresa.

   ```powershell
   Connect-ExchangeOnline
   # ObjectId = "ID do objeto" do APLICATIVO EMPRESARIAL (Enterprise App) — não do registro
   New-ServicePrincipal -AppId <CLIENT_ID> -ObjectId <ENTERPRISE_APP_OBJECT_ID> -DisplayName "Selletiva Chamados"
   New-ManagementScope -Name "Caixa Chamados TI" -RecipientRestrictionFilter "PrimarySmtpAddress -eq 'chamados.ti@seudominio.com.br'"
   New-ManagementRoleAssignment -App <CLIENT_ID> -Role "Application Mail.ReadWrite" -CustomResourceScope "Caixa Chamados TI"
   New-ManagementRoleAssignment -App <CLIENT_ID> -Role "Application Mail.Send"      -CustomResourceScope "Caixa Chamados TI"
   # Teste: deve dar "InScope: True" para a caixa de chamados e False para as demais
   Test-ServicePrincipalAuthorization -Identity <CLIENT_ID> -Resource chamados.ti@seudominio.com.br
   ```

   > **Não** conceda `Mail.ReadWrite`/`Mail.Send` como permissão de aplicativo no Entra. Lá elas valem para **todas** as caixas, e as permissões do Entra somam com as do RBAC. Valide esse passo com o admin do M365.

---

## 3. Primeiro deploy

```bash
git clone <repositório> /opt/selletiva-chamados && cd /opt/selletiva-chamados
cp .env.production.example .env.production   # preencha tudo (APP_URL, senhas, Entra, caixa)
mkdir -p docker/certs                         # copie server.crt (com a cadeia) e server.key
docker compose --env-file .env.production up -d --build
docker compose --env-file .env.production logs -f migrate api worker
```

- O serviço `migrate` aplica as migrations e o seed: cria as filas SMART, RELATORIO, AUTOMACAO e TRIAGEM com suas tags, além de departamentos, SLA, feriados e o admin de emergência.
- Ajuste os departamentos e feriados em **Admin**. Os departamentos do seed são só exemplos.
- **Primeiros administradores:** coloque os e-mails da equipe de TI em `BOOTSTRAP_ADMIN_EMAILS`. Quem estiver nessa lista já entra como Administrador no primeiro login Microsoft. Depois disso, os papéis são definidos em **Admin → Usuários**.

### Teste de aceite

1. Envie da sua conta um e-mail para a caixa com o assunto `[SMART] teste de homologação`.
   - Em até 1 minuto ele deve aparecer na aba **SMART**.
   - Você recebe a confirmação com `[#CH-000001]`.
2. Responda a confirmação com um print anexado. A resposta deve entrar como comentário no mesmo chamado.
3. Envie outro e-mail sem tag. Ele deve cair na **Triagem**.
4. No **Admin → Filas**, crie uma nova aba com uma tag e use **Testar assunto** para conferir o roteamento.

---

## 4. Backup

- **Banco:** agende `scripts/backup.sh` no cron da VM, por exemplo todo dia às 2h:
  `0 2 * * * /opt/selletiva-chamados/scripts/backup.sh`
  O script guarda 30 dias em `backups/`.
- **Anexos:** a pasta `STORAGE_PATH`, por padrão `./data/storage`.
- Inclua `backups/` e a pasta de anexos na rotina de backup da empresa (cópia para outro servidor ou para a nuvem).
- **Restauração:**
  `docker compose --env-file .env.production exec -T db pg_restore -U selletiva -d selletiva_chamados --clean < backups/arquivo.dump`

---

## 5. Atualizar a versão

```bash
cd /opt/selletiva-chamados && git pull
docker compose --env-file .env.production up -d --build   # o migrate roda sozinho antes da API
```

---

## 6. Virada da Winner (go-live)

1. Rode a homologação por alguns dias com 2 ou 3 usuários reais.
2. Divulgue o novo guia (`docs/guia-usuario-abrir-chamado.md`), com o e-mail novo e o link do portal.
3. Rode em paralelo por 1 a 2 semanas. Se chegar um `[SMART]` na Winner, peça para reenviar ao endereço novo.
4. Encerre o uso da aba SMART na Winner. **Infraestrutura continua com a Winner**, como combinado.
