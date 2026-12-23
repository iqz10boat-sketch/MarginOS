CREATE TABLE import_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  source_type varchar(40) NOT NULL CHECK (source_type IN ('ops_event','cost_activity','cost_record','growth_spend')),
  file_name varchar(160) NOT NULL,
  content_hash char(64) NOT NULL,
  header_fields jsonb NOT NULL CHECK (jsonb_typeof(header_fields)='array'),
  status text NOT NULL CHECK (status IN ('ready','needs_review','committed')),
  row_count integer NOT NULL CHECK (row_count >= 1),
  valid_row_count integer NOT NULL CHECK (valid_row_count >= 0),
  invalid_row_count integer NOT NULL CHECK (invalid_row_count >= 0),
  committed_row_count integer NOT NULL DEFAULT 0 CHECK (committed_row_count >= 0),
  duplicate_row_count integer NOT NULL DEFAULT 0 CHECK (duplicate_row_count >= 0),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  committed_at timestamptz,
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,source_type,content_hash),
  CHECK (valid_row_count + invalid_row_count = row_count),
  CHECK (committed_row_count <= row_count),
  CHECK (duplicate_row_count <= committed_row_count),
  CHECK ((status='committed' AND committed_at IS NOT NULL AND committed_row_count=row_count)
      OR (status<>'committed' AND committed_at IS NULL AND committed_row_count=0))
);
CREATE INDEX import_batches_tenant_created_idx ON import_batches(tenant_id,created_at DESC);
CREATE INDEX import_batches_tenant_status_idx ON import_batches(tenant_id,status,created_at DESC);

CREATE TABLE import_batch_rows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  row_number integer NOT NULL CHECK (row_number >= 2),
  raw_data jsonb NOT NULL CHECK (jsonb_typeof(raw_data)='object'),
  normalized_data jsonb CHECK (normalized_data IS NULL OR jsonb_typeof(normalized_data)='object'),
  status text NOT NULL CHECK (status IN ('valid','invalid','committed')),
  errors jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(errors)='array'),
  target_record_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,batch_id,row_number),
  FOREIGN KEY (tenant_id,batch_id) REFERENCES import_batches(tenant_id,id),
  CHECK ((status='invalid' AND normalized_data IS NULL) OR status IN ('valid','committed')),
  CHECK ((status='committed' AND target_record_id IS NOT NULL) OR (status<>'committed' AND target_record_id IS NULL))
);
CREATE INDEX import_batch_rows_batch_idx ON import_batch_rows(tenant_id,batch_id,row_number);

CREATE FUNCTION reject_committed_import_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    RAISE EXCEPTION 'import batches and rows cannot be deleted';
  END IF;

  IF TG_TABLE_NAME='import_batches' THEN
    IF OLD.status='committed' THEN
      RAISE EXCEPTION 'committed import batches are immutable';
    END IF;
  ELSIF TG_TABLE_NAME='import_batch_rows' THEN
    IF EXISTS (
      SELECT 1 FROM import_batches b
      WHERE b.tenant_id=OLD.tenant_id AND b.id=OLD.batch_id AND b.status='committed'
    ) THEN
      RAISE EXCEPTION 'committed import rows are immutable';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER import_batches_no_delete
BEFORE UPDATE OR DELETE ON import_batches
FOR EACH ROW EXECUTE FUNCTION reject_committed_import_mutation();
CREATE TRIGGER import_batch_rows_no_delete
BEFORE UPDATE OR DELETE ON import_batch_rows
FOR EACH ROW EXECUTE FUNCTION reject_committed_import_mutation();

ALTER TABLE import_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE import_batches FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON import_batches
USING (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid)
WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid);

ALTER TABLE import_batch_rows ENABLE ROW LEVEL SECURITY;
ALTER TABLE import_batch_rows FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON import_batch_rows
USING (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid)
WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid);
