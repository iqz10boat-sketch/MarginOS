-- SpendGuard source imports for an authorised, read-only shadow-mode pilot.
ALTER TABLE import_batches
  DROP CONSTRAINT import_batches_source_type_check;
ALTER TABLE import_batches
  ADD CONSTRAINT import_batches_source_type_check
  CHECK (source_type IN (
    'ops_event','cost_activity','cost_record','growth_spend',
    'spend_vendor','spend_purchase_order','spend_goods_receipt','spend_invoice'
  ));

ALTER TABLE purchase_order_lines ADD COLUMN source_line_id varchar(120);
CREATE UNIQUE INDEX purchase_order_lines_source_line_unique
  ON purchase_order_lines(tenant_id,purchase_order_id,source_line_id)
  WHERE source_line_id IS NOT NULL;

CREATE TABLE spend_source_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  entity_type varchar(40) NOT NULL CHECK (entity_type IN ('vendor','purchase_order','goods_receipt','invoice')),
  source_system varchar(80) NOT NULL,
  source_record_id varchar(160) NOT NULL,
  payload_hash char(64) NOT NULL,
  target_record_id uuid NOT NULL,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,entity_type,source_system,source_record_id)
);
CREATE INDEX spend_source_records_target_idx
  ON spend_source_records(tenant_id,entity_type,target_record_id);

ALTER TABLE spend_source_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE spend_source_records FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON spend_source_records
  USING (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid)
  WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid);

CREATE FUNCTION reject_spend_source_record_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'SpendGuard source mappings are append-only';
END;
$$;
CREATE TRIGGER spend_source_records_append_only
  BEFORE UPDATE OR DELETE ON spend_source_records
  FOR EACH ROW EXECUTE FUNCTION reject_spend_source_record_mutation();
