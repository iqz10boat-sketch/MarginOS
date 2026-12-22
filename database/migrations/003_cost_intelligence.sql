CREATE TABLE cost_activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  source_system varchar(80) NOT NULL,
  source_record_id varchar(160) NOT NULL,
  payload_hash char(64) NOT NULL,
  activity_type text NOT NULL CHECK (activity_type IN ('delivery','pickup','repair','service_visit','vehicle_trip','fulfilled_order')),
  status text NOT NULL CHECK (status IN ('completed','failed','cancelled','in_progress')),
  activity_timestamp timestamptz NOT NULL,
  completed_at timestamptz,
  city varchar(120),
  warehouse varchar(120),
  vendor_id uuid,
  product_category varchar(120),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,source_system,source_record_id),
  FOREIGN KEY (tenant_id,vendor_id) REFERENCES vendors(tenant_id,id),
  CHECK ((status='completed' AND completed_at IS NOT NULL) OR (status<>'completed' AND completed_at IS NULL))
);
CREATE INDEX cost_activities_completed_idx ON cost_activities(tenant_id,activity_type,completed_at DESC) WHERE status='completed';
CREATE INDEX cost_activities_city_idx ON cost_activities(tenant_id,city,activity_type,activity_timestamp DESC);

CREATE TABLE cost_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  source_system varchar(80) NOT NULL,
  source_record_id varchar(160) NOT NULL,
  payload_hash char(64) NOT NULL,
  occurred_on date NOT NULL,
  category varchar(100) NOT NULL,
  description varchar(240),
  amount numeric(18,2) NOT NULL CHECK (amount >= 0),
  currency char(3) NOT NULL,
  cost_scope text NOT NULL CHECK (cost_scope IN ('direct','shared')),
  activity_type text NOT NULL CHECK (activity_type IN ('delivery','pickup','repair','service_visit','vehicle_trip','fulfilled_order')),
  activity_id uuid,
  allocation_basis text,
  city varchar(120),
  warehouse varchar(120),
  vendor_id uuid,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,source_system,source_record_id),
  FOREIGN KEY (tenant_id,activity_id) REFERENCES cost_activities(tenant_id,id),
  FOREIGN KEY (tenant_id,vendor_id) REFERENCES vendors(tenant_id,id),
  CHECK (
    (cost_scope='direct' AND activity_id IS NOT NULL AND allocation_basis IS NULL)
    OR
    (cost_scope='shared' AND activity_id IS NULL AND allocation_basis='completed_activities')
  )
);
CREATE INDEX cost_records_period_idx ON cost_records(tenant_id,occurred_on,activity_type,currency);
CREATE INDEX cost_records_city_idx ON cost_records(tenant_id,city,activity_type,occurred_on DESC);
CREATE INDEX cost_records_activity_idx ON cost_records(tenant_id,activity_id) WHERE activity_id IS NOT NULL;

CREATE TABLE cost_budgets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  city varchar(120),
  activity_type text NOT NULL CHECK (activity_type IN ('delivery','pickup','repair','service_visit','vehicle_trip','fulfilled_order')),
  period_start date NOT NULL,
  period_end date NOT NULL,
  currency char(3) NOT NULL,
  planned_amount numeric(18,2) NOT NULL CHECK (planned_amount >= 0),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  CHECK (period_end >= period_start)
);
CREATE UNIQUE INDEX cost_budget_city_unique
  ON cost_budgets(tenant_id,city,activity_type,period_start,period_end,currency)
  WHERE city IS NOT NULL;
CREATE UNIQUE INDEX cost_budget_all_city_unique
  ON cost_budgets(tenant_id,activity_type,period_start,period_end,currency)
  WHERE city IS NULL;

CREATE TABLE cost_metric_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  city varchar(120),
  activity_type text NOT NULL CHECK (activity_type IN ('delivery','pickup','repair','service_visit','vehicle_trip','fulfilled_order')),
  period_start date NOT NULL,
  period_end date NOT NULL,
  currency char(3) NOT NULL,
  direct_cost numeric(18,2) NOT NULL,
  shared_cost numeric(18,2) NOT NULL,
  total_attributable_cost numeric(18,2) NOT NULL,
  completed_activity_count integer NOT NULL CHECK (completed_activity_count >= 0),
  cost_per_completed_activity numeric(18,4),
  planned_cost numeric(18,2),
  cost_variance numeric(18,2),
  foreign_currency_record_count integer NOT NULL DEFAULT 0 CHECK (foreign_currency_record_count >= 0),
  formula_version varchar(40) NOT NULL,
  source_lineage jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(source_lineage)='object'),
  calculated_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  CHECK (period_end >= period_start)
);
CREATE INDEX cost_metric_runs_period_idx ON cost_metric_runs(tenant_id,activity_type,period_start DESC,period_end DESC,created_at DESC);

CREATE FUNCTION reject_cost_metric_run_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'cost metric runs are immutable snapshots';
END;
$$;
CREATE TRIGGER cost_metric_runs_append_only
  BEFORE UPDATE OR DELETE ON cost_metric_runs
  FOR EACH ROW EXECUTE FUNCTION reject_cost_metric_run_mutation();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['cost_activities','cost_records','cost_budgets','cost_metric_runs'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format(
      'CREATE POLICY tenant_scope ON %I USING (tenant_id = nullif(current_setting(''app.tenant_id'',true),'''')::uuid) WITH CHECK (tenant_id = nullif(current_setting(''app.tenant_id'',true),'''')::uuid)',
      t
    );
  END LOOP;
END $$;
