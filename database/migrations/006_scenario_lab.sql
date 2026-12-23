CREATE TABLE scenario_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  name varchar(160) NOT NULL,
  growth_metric_run_id uuid NOT NULL,
  cost_metric_run_id uuid,
  formula_version varchar(40) NOT NULL,
  assumptions jsonb NOT NULL CHECK (jsonb_typeof(assumptions)='object'),
  results jsonb NOT NULL CHECK (jsonb_typeof(results)='object'),
  source_lineage jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(source_lineage)='object'),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  FOREIGN KEY (tenant_id,growth_metric_run_id) REFERENCES growth_metric_runs(tenant_id,id),
  FOREIGN KEY (tenant_id,cost_metric_run_id) REFERENCES cost_metric_runs(tenant_id,id)
);
CREATE INDEX scenario_runs_created_idx ON scenario_runs(tenant_id,created_at DESC);

CREATE FUNCTION reject_scenario_run_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'scenario runs are immutable snapshots';
END;
$$;
CREATE TRIGGER scenario_runs_append_only
BEFORE UPDATE OR DELETE ON scenario_runs
FOR EACH ROW EXECUTE FUNCTION reject_scenario_run_mutation();

ALTER TABLE scenario_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE scenario_runs FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON scenario_runs
USING (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid)
WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid);
