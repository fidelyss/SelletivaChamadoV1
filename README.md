# Selletiva Chamados

Sistema de chamados da TI da Selletiva. Ele substitui a aba SMART do sistema da Winner e mantém o padrão que os usuários já usam: **e-mail com tag no assunto** (`[SMART]`, `[RELATORIO]`, `[AUTOMACAO]`…). Também acrescenta portal web, assistente com IA, painel por filas, SLA, dashboard e dados para o Power BI.

## Visão geral

```
Outlook ──e-mail [TAG]──► caixa chamados.ti@ (M365) ──Graph──► worker ─┐
                                                                        ├─► PostgreSQL ──► Power BI (schema bi)
Navegador ──HTTPS──► nginx ──► portal React ──/api──► API Fastify ─────┘
                                                        └─ Claude (triagem, opcional)
```

| Pasta | O que tem |
|---|---|
| `packages/shared` | Regras compartilhadas: **parser de tags do assunto**, leitura de campos do corpo do e-mail, SLA em horário comercial, validações (Zod) e constantes (status, prioridades, evidências) |
| `apps/api` | API Fastify + Prisma (Postgres) e **worker** (lê a caixa de e-mail, envia notificações, manutenção) |
| `apps/web` | Portal React: abrir chamado (assistente), meus chamados, painel da TI com abas por fila, dashboard e admin |
| `docker/`, `docker-compose.yml` | Implantação (nginx + API + worker + Postgres) |
| `docs/` | Guia do usuário, implantação, Power BI, plano de ação e a pasta da marca |

## Rodando em desenvolvimento (Windows, sem Docker)

Pré-requisito: Node.js 22 ou mais recente.

```powershell
npm install
npm run db:start                     # Postgres embutido em localhost:5433 (deixe este terminal aberto)
copy apps\api\.env.example apps\api\.env
npm run db:deploy -w @selletiva/api  # cria as tabelas e as views do Power BI
npm run db:seed -w @selletiva/api    # filas/tags, departamentos, SLA, usuários e chamados de exemplo
npm run dev:api                      # API em http://localhost:3333
npm run dev:worker                   # worker (sem caixa configurada, os e-mails ficam "simulados")
npm run dev:web                      # portal em http://localhost:5173
```

Em desenvolvimento, a tela de login lista os usuários de exemplo para entrar com 1 clique (`AUTH_DEV_LOGIN=true`).
Para testar o padrão de e-mail sem ter a caixa configurada, use **Admin → E-mail → Simular e-mail recebido**.

## Testes

```powershell
npm test                     # todos os pacotes
npm test -w @selletiva/shared  # parser de tags, campos do corpo, SLA (unitários)
npm test -w @selletiva/api     # integração: e-mail→chamado, portal, permissões, admin, relatórios (usa o Postgres de dev)
```

## Regras do roteamento por e-mail

- A tag pode estar entre `[ ]`, `( )`, `{ }`, `< >` ou aspas (retas ou curvas do Outlook). Também vale `TAG:` no início ou a primeira palavra do assunto.
- Maiúsculas, minúsculas e acentos são ignorados: `[Relatório]` = `[RELATORIO]`.
- As tags de cada fila são cadastradas em **Admin → Filas**. Uma tag não pode pertencer a duas filas.
- Assunto sem tag conhecida vai para a fila de **Triagem**.
- Um e-mail com `[#CH-000123]` no assunto, ou da mesma conversa do Outlook, vira **comentário** no chamado. Só vale se o remetente for o solicitante ou alguém da TI.
- O e-mail ignora respostas automáticas, remetentes de sistema e a própria caixa (anti-loop), além de mensagens duplicadas.
- Campos no corpo no formato `Rótulo: valor` preenchem o chamado. São eles: Departamento, Responsável, Desde quando, Como está executando, Seguradora…

## Configuração

Todas as variáveis estão documentadas em `apps/api/.env.example` (dev) e em `.env.production.example` (produção).
Sem as credenciais do Entra ID, a caixa de e-mail e a IA, o sistema continua funcionando:

- o login é feito pelo modo dev ou pelo admin local;
- os e-mails ficam simulados;
- a triagem usa uma heurística local.

## Documentação

- [Plano de ação](docs/plano-de-acao.md)
- [Guia do usuário: como abrir chamado](docs/guia-usuario-abrir-chamado.md)
- [Implantação no servidor (Windows Server, Entra ID, caixa, backup)](docs/implantacao-servidor.md)
- [Power BI](docs/power-bi.md)
- [Identidade visual: onde colocar logo e prints](docs/marca/README.md)
