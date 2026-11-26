-- Views para o Power BI (schema "bi"), com nomes de colunas em português e datas em horário de Brasília.
-- Conecte o Power BI com o usuário somente leitura "powerbi_reader" (veja docs/power-bi.md).

CREATE SCHEMA IF NOT EXISTS bi;

CREATE OR REPLACE VIEW bi.vw_chamados AS
SELECT
  t.id                                                     AS chamado_id,
  'CH-' || lpad(t.number::text, 6, '0')                    AS protocolo,
  t.number                                                 AS numero,
  t.title                                                  AS assunto,
  t.status::text                                           AS status_codigo,
  CASE t.status
    WHEN 'NEW' THEN 'Novo'
    WHEN 'IN_PROGRESS' THEN 'Em atendimento'
    WHEN 'WAITING_USER' THEN 'Aguardando usuário'
    WHEN 'WAITING_THIRD_PARTY' THEN 'Aguardando terceiro'
    WHEN 'RESOLVED' THEN 'Resolvido'
    WHEN 'CLOSED' THEN 'Fechado'
    WHEN 'CANCELED' THEN 'Cancelado'
  END                                                      AS status,
  CASE t.priority
    WHEN 'URGENT' THEN 'Urgente'
    WHEN 'IMPORTANT' THEN 'Importante'
    WHEN 'MEDIUM' THEN 'Média'
    WHEN 'LOW' THEN 'Baixa'
  END                                                      AS prioridade,
  CASE t.channel WHEN 'EMAIL' THEN 'E-mail' ELSE 'Portal' END AS canal,
  q.key                                                    AS fila_chave,
  q.name                                                   AS fila,
  c.name                                                   AS categoria,
  d.name                                                   AS departamento,
  r.name                                                   AS solicitante,
  r.email                                                  AS solicitante_email,
  t.responsible_name                                       AS responsavel_demanda,
  a.name                                                   AS tecnico,
  t.created_at AT TIME ZONE 'America/Sao_Paulo'            AS aberto_em,
  (t.created_at AT TIME ZONE 'America/Sao_Paulo')::date    AS data_abertura,
  t.first_response_at AT TIME ZONE 'America/Sao_Paulo'     AS primeira_resposta_em,
  t.resolved_at AT TIME ZONE 'America/Sao_Paulo'           AS resolvido_em,
  t.closed_at AT TIME ZONE 'America/Sao_Paulo'             AS fechado_em,
  t.first_response_due_at AT TIME ZONE 'America/Sao_Paulo' AS prazo_primeira_resposta,
  t.resolution_due_at AT TIME ZONE 'America/Sao_Paulo'     AS prazo_solucao,
  t.due_at AT TIME ZONE 'America/Sao_Paulo'                AS prazo_combinado,
  t.status IN ('NEW', 'IN_PROGRESS', 'WAITING_USER', 'WAITING_THIRD_PARTY') AS em_aberto,
  CASE
    WHEN t.resolved_at IS NULL OR t.resolution_due_at IS NULL THEN NULL
    ELSE t.resolved_at <= t.resolution_due_at
  END                                                      AS sla_cumprido,
  (t.status IN ('NEW', 'IN_PROGRESS', 'WAITING_USER', 'WAITING_THIRD_PARTY')
    AND t.resolution_due_at < now())                       AS sla_estourado_em_aberto,
  round((extract(epoch FROM (coalesce(t.first_response_at, now()) - t.created_at)) / 3600.0)::numeric, 2)
                                                           AS horas_ate_primeira_resposta,
  round((extract(epoch FROM (coalesce(t.resolved_at, now()) - t.created_at)) / 3600.0)::numeric, 2)
                                                           AS horas_ate_solucao,
  t.insurer                                                AS seguradora,
  t.broker                                                 AS corretor,
  t.module                                                 AS modulo,
  t.since                                                  AS desde_quando,
  t.missing_info                                           AS faltam_informacoes,
  t.satisfaction                                           AS avaliacao,
  (SELECT count(*) FROM ticket_comments tc WHERE tc.ticket_id = t.id AND NOT tc.internal) AS qtd_mensagens,
  (SELECT count(*) FROM attachments at WHERE at.ticket_id = t.id)                         AS qtd_anexos,
  t.last_activity_at AT TIME ZONE 'America/Sao_Paulo'      AS ultima_atividade_em
FROM tickets t
JOIN queues q          ON q.id = t.queue_id
JOIN users r           ON r.id = t.requester_id
LEFT JOIN categories c ON c.id = t.category_id
LEFT JOIN departments d ON d.id = t.department_id
LEFT JOIN users a      ON a.id = t.assignee_id;

CREATE OR REPLACE VIEW bi.vw_eventos AS
SELECT
  e.id                                          AS evento_id,
  e.ticket_id                                   AS chamado_id,
  'CH-' || lpad(t.number::text, 6, '0')         AS protocolo,
  e.type::text                                  AS tipo,
  e.from_value                                  AS de,
  e.to_value                                    AS para,
  u.name                                        AS autor,
  e.created_at AT TIME ZONE 'America/Sao_Paulo' AS ocorrido_em
FROM ticket_events e
JOIN tickets t    ON t.id = e.ticket_id
LEFT JOIN users u ON u.id = e.actor_id;

CREATE OR REPLACE VIEW bi.vw_sla AS
SELECT
  date_trunc('month', aberto_em)::date                AS mes,
  fila,
  prioridade,
  count(*)                                            AS total,
  count(*) FILTER (WHERE em_aberto)                   AS em_aberto,
  count(*) FILTER (WHERE sla_cumprido IS TRUE)        AS sla_cumprido,
  count(*) FILTER (WHERE sla_cumprido IS FALSE)       AS sla_estourado,
  round(avg(horas_ate_solucao) FILTER (WHERE resolvido_em IS NOT NULL), 2) AS media_horas_ate_solucao
FROM bi.vw_chamados
GROUP BY 1, 2, 3;

-- Papel somente leitura para o Power BI (o DBA define a senha: ALTER ROLE powerbi_reader LOGIN PASSWORD '...')
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'powerbi_reader') THEN
    CREATE ROLE powerbi_reader NOLOGIN;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA bi TO powerbi_reader;
GRANT SELECT ON ALL TABLES IN SCHEMA bi TO powerbi_reader;
ALTER DEFAULT PRIVILEGES IN SCHEMA bi GRANT SELECT ON TABLES TO powerbi_reader;
