CREATE TABLE report_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  report_type varchar(40) NOT NULL CHECK (report_type IN ('workspace_summary','finance_summary','growth_summary','operations_summary')),
  name varchar(180) NOT NULL,
  parameters jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(parameters)='object'),
  results jsonb NOT NULL CHECK (jsonb_typeof(results)='object'),
  source_lineage jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(source_lineage)='object'),
  formula_version varchar(40) NOT NULL,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id)
);
CREATE INDEX report_runs_tenant_created_idx ON report_runs(tenant_id,created_at DESC);

CREATE FUNCTION reject_report_run_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'report runs are immutable snapshots';
END;
$$;
CREATE TRIGGER report_runs_append_only
BEFORE UPDATE OR DELETE ON report_runs
FOR EACH ROW EXECUTE FUNCTION reject_report_run_mutation();

ALTER TABLE report_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE report_runs FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON report_runs
USING (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid)
WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid);
