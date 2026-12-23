CREATE TABLE marketing_channels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  channel_code varchar(80) NOT NULL,
  name varchar(160) NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,channel_code)
);

CREATE TABLE marketing_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  channel_id uuid NOT NULL,
  campaign_code varchar(100) NOT NULL,
  name varchar(180) NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','completed')),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,campaign_code),
  FOREIGN KEY (tenant_id,channel_id) REFERENCES marketing_channels(tenant_id,id)
);
CREATE INDEX marketing_campaigns_channel_idx ON marketing_campaigns(tenant_id,channel_id);

CREATE TABLE marketing_spend (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  campaign_id uuid NOT NULL,
  source_system varchar(80) NOT NULL,
  source_record_id varchar(160) NOT NULL,
  payload_hash char(64) NOT NULL,
  occurred_on date NOT NULL,
  amount numeric(18,2) NOT NULL CHECK (amount>=0),
  currency char(3) NOT NULL,
  city varchar(120),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,source_system,source_record_id),
  FOREIGN KEY (tenant_id,campaign_id) REFERENCES marketing_campaigns(tenant_id,id)
);
CREATE INDEX marketing_spend_campaign_period_idx ON marketing_spend(tenant_id,campaign_id,occurred_on,currency);

CREATE TABLE customer_acquisitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  customer_key_hash char(64) NOT NULL,
  source_system varchar(80) NOT NULL,
  source_record_id varchar(160) NOT NULL,
  payload_hash char(64) NOT NULL,
  acquired_at date NOT NULL,
  city varchar(120),
  product_category varchar(120),
  attribution_method text NOT NULL CHECK (attribution_method IN ('first_touch','last_touch','linear','manual')),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,source_system,source_record_id)
);
CREATE INDEX customer_acquisitions_cohort_idx ON customer_acquisitions(tenant_id,acquired_at,city);
CREATE INDEX customer_acquisitions_key_idx ON customer_acquisitions(tenant_id,customer_key_hash);

CREATE TABLE acquisition_attributions (
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  acquisition_id uuid NOT NULL,
  campaign_id uuid NOT NULL,
  attribution_method text NOT NULL CHECK (attribution_method IN ('first_touch','last_touch','linear','manual')),
  attribution_weight numeric(9,8) NOT NULL CHECK (attribution_weight>0 AND attribution_weight<=1),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,acquisition_id,campaign_id),
  FOREIGN KEY (tenant_id,acquisition_id) REFERENCES customer_acquisitions(tenant_id,id),
  FOREIGN KEY (tenant_id,campaign_id) REFERENCES marketing_campaigns(tenant_id,id)
);
CREATE INDEX acquisition_attributions_campaign_idx ON acquisition_attributions(tenant_id,campaign_id,acquisition_id);

CREATE FUNCTION validate_acquisition_attribution_total() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE target_tenant uuid; target_acquisition uuid; row_count integer; total_weight numeric;
BEGIN
  IF TG_OP='DELETE' THEN target_tenant:=OLD.tenant_id; target_acquisition:=OLD.acquisition_id;
  ELSE target_tenant:=NEW.tenant_id; target_acquisition:=NEW.acquisition_id; END IF;
  SELECT count(*),COALESCE(sum(attribution_weight),0) INTO row_count,total_weight
    FROM acquisition_attributions
   WHERE tenant_id=target_tenant AND acquisition_id=target_acquisition;
  IF row_count=0 OR total_weight<>1.00000000 THEN
    RAISE EXCEPTION 'acquisition attribution weights must total exactly 1.00000000';
  END IF;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER acquisition_attribution_total_check
AFTER INSERT OR UPDATE OR DELETE ON acquisition_attributions
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION validate_acquisition_attribution_total();

CREATE TABLE customer_monthly_economics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  acquisition_id uuid NOT NULL,
  source_system varchar(80) NOT NULL,
  source_record_id varchar(160) NOT NULL,
  payload_hash char(64) NOT NULL,
  month_start date NOT NULL CHECK (EXTRACT(DAY FROM month_start)=1),
  subscription_revenue numeric(18,2) NOT NULL CHECK (subscription_revenue>=0),
  variable_costs numeric(18,2) NOT NULL CHECK (variable_costs>=0),
  currency char(3) NOT NULL,
  status text NOT NULL CHECK (status IN ('active','cancelled')),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,source_system,source_record_id),
  UNIQUE (tenant_id,acquisition_id,month_start),
  FOREIGN KEY (tenant_id,acquisition_id) REFERENCES customer_acquisitions(tenant_id,id)
);
CREATE INDEX customer_economics_month_idx ON customer_monthly_economics(tenant_id,month_start,status,currency);

CREATE TABLE growth_metric_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  campaign_id uuid NOT NULL,
  acquisition_period_start date NOT NULL,
  acquisition_period_end date NOT NULL,
  contribution_month date NOT NULL CHECK (EXTRACT(DAY FROM contribution_month)=1),
  currency char(3) NOT NULL,
  attribution_method text NOT NULL,
  attributed_spend numeric(18,2),
  foreign_currency_spend_records integer NOT NULL DEFAULT 0,
  acquired_customer_equivalents numeric(18,8) NOT NULL,
  customer_acquisition_cost numeric(18,4),
  active_customer_equivalents numeric(18,8) NOT NULL,
  cancelled_customer_equivalents numeric(18,8) NOT NULL,
  missing_economics_equivalents numeric(18,8) NOT NULL,
  foreign_currency_economics_records integer NOT NULL DEFAULT 0,
  weighted_monthly_contribution numeric(18,2) NOT NULL,
  weighted_active_contribution numeric(18,2) NOT NULL,
  monthly_contribution_per_active_customer numeric(18,4),
  cac_payback_months numeric(18,4),
  recorded_retention_rate numeric(9,4),
  monthly_economics_coverage_rate numeric(9,4),
  formula_version varchar(40) NOT NULL,
  source_lineage jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(source_lineage)='object'),
  calculated_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  FOREIGN KEY (tenant_id,campaign_id) REFERENCES marketing_campaigns(tenant_id,id),
  CHECK (acquisition_period_end>=acquisition_period_start),
  CHECK (acquired_customer_equivalents>=0),
  CHECK (active_customer_equivalents>=0),
  CHECK (cancelled_customer_equivalents>=0),
  CHECK (missing_economics_equivalents>=0)
);
CREATE INDEX growth_metric_runs_campaign_idx ON growth_metric_runs(tenant_id,campaign_id,acquisition_period_start DESC,created_at DESC);

CREATE FUNCTION reject_growth_metric_run_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'growth metric runs are immutable snapshots'; END;
$$;
CREATE TRIGGER growth_metric_runs_append_only
BEFORE UPDATE OR DELETE ON growth_metric_runs
FOR EACH ROW EXECUTE FUNCTION reject_growth_metric_run_mutation();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['marketing_channels','marketing_campaigns','marketing_spend','customer_acquisitions','acquisition_attributions','customer_monthly_economics','growth_metric_runs'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format(
      'CREATE POLICY tenant_scope ON %I USING (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid) WITH CHECK (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid)',
      t
    );
  END LOOP;
END $$;
