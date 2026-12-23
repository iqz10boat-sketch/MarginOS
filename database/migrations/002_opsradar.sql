CREATE TABLE operational_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  entity_type varchar(60) NOT NULL,
  entity_id varchar(160) NOT NULL,
  event_type varchar(80) NOT NULL,
  event_timestamp timestamptz NOT NULL,
  ingested_at timestamptz NOT NULL DEFAULT now(),
  source_system varchar(80) NOT NULL,
  source_event_id varchar(160) NOT NULL,
  source_record_id varchar(160) NOT NULL,
  correlation_id varchar(160),
  schema_version varchar(32) NOT NULL DEFAULT '1.0',
  payload_hash char(64) NOT NULL,
  attributes jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(attributes)='object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,source_system,source_event_id)
);
CREATE INDEX operational_events_entity_time_idx ON operational_events(tenant_id,entity_type,entity_id,event_timestamp DESC);
CREATE INDEX operational_events_correlation_time_idx ON operational_events(tenant_id,correlation_id,event_timestamp DESC) WHERE correlation_id IS NOT NULL;
CREATE INDEX operational_events_type_time_idx ON operational_events(tenant_id,event_type,event_timestamp DESC);

CREATE TABLE operational_exceptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  event_id uuid NOT NULL,
  entity_type varchar(60) NOT NULL,
  entity_id varchar(160) NOT NULL,
  code varchar(80) NOT NULL,
  severity text NOT NULL CHECK (severity IN ('low','medium','high','critical')),
  priority_score integer NOT NULL CHECK (priority_score BETWEEN 0 AND 100),
  score_factors jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(score_factors)='object'),
  recommendation text NOT NULL,
  evidence jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(evidence)='object'),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','accepted_risk')),
  resolution_note text,
  reviewed_by uuid REFERENCES users(id),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,event_id,code),
  FOREIGN KEY (tenant_id,event_id) REFERENCES operational_events(tenant_id,id)
);
CREATE INDEX operational_exceptions_priority_idx ON operational_exceptions(tenant_id,status,priority_score DESC,created_at DESC);
CREATE INDEX operational_exceptions_entity_idx ON operational_exceptions(tenant_id,entity_type,entity_id,created_at DESC);

CREATE FUNCTION reject_operational_event_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'operational events are append-only';
END;
$$;
CREATE TRIGGER operational_events_append_only BEFORE UPDATE OR DELETE ON operational_events
FOR EACH ROW EXECUTE FUNCTION reject_operational_event_mutation();

ALTER TABLE operational_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE operational_events FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON operational_events
  USING (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid)
  WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid);
ALTER TABLE operational_exceptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE operational_exceptions FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON operational_exceptions
  USING (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid)
  WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid);
