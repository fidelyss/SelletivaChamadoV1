# Plano de Ação: Selletiva Chamados

**Demanda:** criar um sistema de chamados próprio da Selletiva, com a identidade visual da empresa, para substituir o sistema da Winner.
**Por quê:**
- O sistema da Winner passou a ser cobrado.
- Ele tem a marca deles.
- O controle dos chamados hoje está espalhado entre a Winner e o Planner.

**Meta:** MVP em teste em **10/12/2026**. A partir daí o Duda pode encerrar a ferramenta da Winner para a parte de sistemas.
**Referências:** o fluxo atual da Winner (e-mail com `[SMART]` cai numa aba própria) e as boas práticas do Desk Manager (SLA, portal, histórico e relatórios).

## Premissas combinadas na reunião

1. **O padrão do usuário não muda.** O chamado continua sendo aberto por e-mail, com a tag no assunto: `[SMART]`, `[RELATORIO]`, `[AUTOMACAO]`… Cada tag é uma aba, e novas abas podem ser criadas sem programar.
2. **Infraestrutura continua com a Winner.** O fluxo é o de sempre: e-mail da Winner, sem tag.
3. **Campos obrigatórios:** departamento, nome do responsável e assunto, além de descrição e evidências (anexo, print e captura de tela).
4. **Portal com login.** O usuário abre o chamado e acompanha por lá. Um **assistente com IA** pergunta o que falta:
   - a hora em que aconteceu;
   - desde quando acontece;
   - como o usuário está executando;
   - como era antes;
   - qual seguradora ou corretor está envolvido.
5. **Gestão completa:** status, prioridade (Urgente, Importante, Média e Baixa, como no Planner), responsável, SLA e histórico.
6. **Relatórios próprios.** Os dados vão direto para o banco, com views prontas para o Power BI. O Planner deixa de ser usado para os chamados.

## Decisões técnicas

| Tema | Decisão |
|---|---|
| Linguagem | TypeScript (JavaScript) em todo o projeto |
| Frontend | React + Vite + Tailwind |
| Backend | Node.js + Fastify, mais um worker separado para e-mail e manutenção |
| Banco | PostgreSQL + Prisma, com views `bi.*` para o Power BI |
| E-mail | Microsoft 365, lido via Graph API numa caixa compartilhada `chamados.ti@`. O acesso fica restrito a essa caixa |
| Login | SSO Microsoft (a mesma conta do Outlook), com um admin local de emergência |
| IA | Claude (Anthropic), opcional. Sem a chave, uma heurística local assume. Os anexos nunca vão para a IA |
| Servidor | Windows Server com Docker, numa VM Linux no Hyper-V (recomendado) ou no WSL2 |

## Tarefas (para o Planner)

### Fase 0: Kickoff (26–28/11)
- [ ] Criar a demanda no Planner com estas tarefas.
- [ ] Pedir ao Rafael o logo da Selletiva em SVG ou PNG, nas versões clara e escura.
- [ ] Tirar prints do Selletiva Smart e colocar em `docs/marca/`.
- [ ] Tirar prints da tela atual da Winner (abas, status e detalhe do chamado).
- [ ] Pedir a caixa compartilhada de **teste**. Sugestão: `chamados.ti.teste@`. Em produção será `chamados.ti@`, criada pela Paulina.
- [ ] Pedir ao admin do M365 o App Registration no Entra ID (passo a passo em `docs/implantacao-servidor.md`).
- [ ] Definir o servidor: VM Linux no Hyper-V, DNS `chamados.<domínio>` e certificado HTTPS.
- [ ] (Opcional) Pedir a chave da API da Anthropic para o assistente com IA.

### Fase 1: MVP (01–10/12)
- [x] Estrutura do projeto: monorepo, banco, migrations e Docker.
- [x] Parser de tags do assunto, tolerante a maiúsculas, acentos, aspas e `RE:`/`ENC:`. Tem testes automatizados.
- [x] Filas/abas configuráveis com tags (SMART, RELATORIO, AUTOMACAO e TRIAGEM) e categorias.
- [x] E-mail vira chamado: anexos e prints colados no corpo, leitura dos campos do modelo no corpo e confirmação com protocolo `[#CH-000123]`.
- [x] Resposta por e-mail vira comentário no mesmo chamado, com deduplicação e anti-loop.
- [x] Status, prioridade, responsável, prazo, comentários e notas internas, com trilha de auditoria.
- [x] Notificações por e-mail, com templates da marca.
- [x] SLA em horário comercial, com feriados.
- [x] Login SSO Microsoft, admin local de emergência e login de desenvolvimento.
- [x] Dashboard, exportação CSV e views para o Power BI.
- [x] Testes automatizados: 51 unitários e 30 de integração.
- [x] Portal do solicitante: assistente em 4 passos com IA, anexos, Ctrl+V de print e captura de tela, além de "Meus chamados".
- [x] Painel da TI com abas por fila e contadores, lista e Kanban, filtros e atualização em tempo real.
- [x] Detalhe do chamado com histórico, notas internas, atendimento, completar informações e avaliação.
- [x] Dashboard (KPIs, gráficos, importantes parados, CSV) e Admin (filas/tags, departamentos, usuários, SLA, feriados, simulador e log de e-mails).
- [ ] Aplicar o logo e a paleta oficiais (depende da Fase 0).
- [ ] Configurar a caixa de teste e o Entra ID, e fazer o teste de aceite (`docs/implantacao-servidor.md`, seção 3).
- [ ] Deploy de homologação e teste com 2 ou 3 usuários.

### Fase 2: Consolidação (dez/jan)
- [x] Assistente de IA para triagem e perguntas de evidência, com alternativa sem IA.
- [x] Pesquisa de satisfação e fechamento automático após 5 dias resolvido.
- [x] Kanban e atualização em tempo real (SSE).
- [ ] Pausar o SLA enquanto o chamado estiver "Aguardando usuário".
- [ ] Alertas de SLA em risco por e-mail ou Teams.
- [ ] Painel no Power BI conectado às views `bi.*`.

### Fase 3: Evolução
- [ ] Base de conhecimento/FAQ, com a IA sugerindo artigos antes de abrir o chamado.
- [ ] Automações do tipo "se X então Y" e notificações no Teams.
- [ ] Atendimento a outras áreas (RH, Financeiro…) com catálogo de serviços e aprovações, como no Desk Manager.

### Virada (go-live)
- [ ] Divulgar o novo guia (`docs/guia-usuario-abrir-chamado.md`) com o e-mail novo e o link do portal.
- [ ] Rodar 1 a 2 semanas em paralelo com a Winner.
- [ ] Encerrar o uso da aba SMART na Winner.
