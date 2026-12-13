-- BizIntel AI PostgreSQL schema. Run manually, e.g.:
--   createdb -U postgres bizintel
--   psql -U postgres -d bizintel -f sql/schema.sql

CREATE TABLE IF NOT EXISTS datasets (
    id          SERIAL PRIMARY KEY,
    filename    VARCHAR(255) NOT NULL,
    columns     JSONB        NOT NULL,
    row_count   INTEGER      NOT NULL,
    content     BYTEA,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);
-- Upgrade for databases created before the CSV was stored in the table.
ALTER TABLE datasets ADD COLUMN IF NOT EXISTS content BYTEA;

CREATE TABLE IF NOT EXISTS analyses (
    id              SERIAL PRIMARY KEY,
    dataset_id      INTEGER     NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
    objective       TEXT        NOT NULL,
    status          VARCHAR(32) NOT NULL DEFAULT 'pending',
    supervisor_plan JSONB,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_analyses_dataset_id ON analyses(dataset_id);

CREATE TABLE IF NOT EXISTS agent_runs (
    id            SERIAL PRIMARY KEY,
    analysis_id   INTEGER     NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
    agent_name    VARCHAR(64) NOT NULL,
    status        VARCHAR(32) NOT NULL DEFAULT 'running',
    assigned_task JSONB,
    result        JSONB,
    started_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS ix_agent_runs_analysis_id ON agent_runs(analysis_id);

CREATE TABLE IF NOT EXISTS findings (
    id            SERIAL PRIMARY KEY,
    agent_run_id  INTEGER     NOT NULL REFERENCES agent_runs(id) ON DELETE CASCADE,
    findings      JSONB       NOT NULL,
    review_status VARCHAR(32) NOT NULL DEFAULT 'pending'
);
CREATE INDEX IF NOT EXISTS ix_findings_agent_run_id ON findings(agent_run_id);

CREATE TABLE IF NOT EXISTS reports (
    id             SERIAL PRIMARY KEY,
    analysis_id    INTEGER     NOT NULL UNIQUE REFERENCES analyses(id) ON DELETE CASCADE,
    report_content TEXT        NOT NULL,
    charts_data    JSONB,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
