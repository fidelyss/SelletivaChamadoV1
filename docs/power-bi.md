# Power BI: conectando nos chamados

O banco tem um schema **`bi`** com views prontas para relatório. As colunas estão em português e as datas em horário de Brasília. A ideia é substituir o controle que hoje sai do Planner.

| View | Conteúdo |
|---|---|
| `bi.vw_chamados` | Uma linha por chamado. Traz protocolo, fila, categoria, status, prioridade, departamento, solicitante, responsável pela demanda, técnico, datas, prazos de SLA, se o SLA foi cumprido, horas até a 1ª resposta e até a solução, seguradora, corretor, módulo, avaliação, quantidade de mensagens e de anexos. |
| `bi.vw_eventos` | Trilha de auditoria: cada mudança de status, prioridade, fila e responsável, com autor e horário. Serve para medir quanto tempo cada chamado ficou em cada status. |
| `bi.vw_sla` | Resumo mensal por fila e prioridade: total, em aberto, SLA cumprido, SLA estourado e média de horas até a solução. |

## 1. Criar a senha do usuário somente leitura

Este passo é feito uma única vez, no servidor:

```bash
docker compose --env-file .env.production exec db \
  psql -U selletiva -d selletiva_chamados \
  -c "ALTER ROLE powerbi_reader LOGIN PASSWORD 'uma-senha-forte'"
```

O papel `powerbi_reader` **só enxerga o schema `bi`**. Ele não tem acesso às tabelas internas, a sessões nem a anexos.

## 2. Liberar o acesso pela rede

No `.env.production`, troque `POSTGRES_PUBLISH_PORT=127.0.0.1:5432` por `0.0.0.0:5432`. Depois rode `docker compose ... up -d`. No firewall, libere a porta 5432 **apenas** para o IP de quem usa o Power BI Desktop e para o servidor do gateway.

## 3. Conectar

1. Abra o Power BI Desktop e vá em **Obter dados → Banco de dados PostgreSQL**.
2. Preencha **Servidor** com `IP-OU-NOME-DO-SERVIDOR:5432` e **Banco** com `selletiva_chamados`. Use o modo **Importar**.
3. Em credenciais, escolha **Banco de dados**, com o usuário `powerbi_reader` e a senha criada no passo 1.
4. Selecione as views `bi.vw_chamados`, `bi.vw_eventos` e `bi.vw_sla`.

Para a atualização automática no Power BI Service, instale o **On-premises data gateway** numa máquina da rede e cadastre essa mesma fonte nele.

## 4. Visões sugeridas (pedidas na reunião)

- Chamados abertos e resolvidos por mês (`data_abertura`, `resolvido_em`).
- **Qual departamento abre mais chamados**: `departamento`.
- **Qual problema mais acontece**: `fila` + `categoria` (relatório, sistema, automação…).
- **Quem resolve mais**: `tecnico`, filtrando `resolvido_em` não nulo.
- **Importantes e urgentes parados**: `em_aberto = true`, `prioridade in (Urgente, Importante)` e `ultima_atividade_em` antiga.
- % de SLA cumprido por fila e prioridade, usando `bi.vw_sla`.
- Satisfação média: `avaliacao`.

Sem Power BI, também dá para exportar CSV pela tela **Dashboard** do sistema. O arquivo abre direto no Excel.
