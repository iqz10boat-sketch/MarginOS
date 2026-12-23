CREATE TABLE import_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  dataset varchar(40) NOT NULL CHECK (dataset IN ('cost.activities','cost.records','growth.spend','ops.events')),
  file_name varchar(180) NOT NULL,
  content_sha256 char(64) NOT NULL,
  status text NOT NULL CHECK (status IN ('validated','rejected','committed')),
  row_count integer NOT NULL CHECK (row_count>=0),
  valid_row_count integer NOT NULL CHECK (valid_row_count>=0),
  invalid_row_count integer NOT NULL CHECK (invalid_row_count>=0),
  imported_row_count integer NOT NULL DEFAULT 0 CHECK (imported_row_count>=0),
  duplicate_row_count integer NOT NULL DEFAULT 0 CHECK (duplicate_row_count>=0),
  created_by uuid REFERENCES users(id),
  committed_by uuid REFERENCES users(id),
  committed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,dataset,content_sha256),
  CHECK (valid_row_count+invalid_row_count=row_count)
);
CREATE INDEX import_batches_tenant_created_idx ON import_batches(tenant_id,created_at DESC);

CREATE TABLE import_batch_rows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  row_number integer NOT NULL CHECK (row_number>0),
  raw_row jsonb NOT NULL CHECK (jsonb_typeof(raw_row)='object'),
  normalized_row jsonb,
  validation_errors jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(validation_errors)='array'),
  status text NOT NULL CHECK (status IN ('valid','invalid','committed','duplicate')),
  result_resource_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,batch_id,row_number),
  FOREIGN KEY (tenant_id,batch_id) REFERENCES import_batches(tenant_id,id)
);
CREATE INDEX import_batch_rows_status_idx ON import_batch_rows(tenant_id,batch_id,status,row_number);

CREATE FUNCTION guard_import_batch_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    RAISE EXCEPTION 'import batches cannot be deleted';
  END IF;
  IF OLD.status='committed' THEN
    RAISE EXCEPTION 'committed import batches are immutable';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER import_batches_guard_update
BEFORE UPDATE OR DELETE ON import_batches
FOR EACH ROW EXECUTE FUNCTION guard_import_batch_mutation();

CREATE FUNCTION guard_import_row_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE target_tenant uuid; target_batch uuid; parent_status text;
BEGIN
  IF TG_OP='DELETE' THEN
    target_tenant:=OLD.tenant_id; target_batch:=OLD.batch_id;
  ELSE
    target_tenant:=NEW.tenant_id; target_batch:=NEW.batch_id;
  END IF;
  SELECT status INTO parent_status FROM import_batches
    WHERE tenant_id=target_tenant AND id=target_batch;
  IF parent_status='committed' THEN
    RAISE EXCEPTION 'rows in committed import batches are immutable';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END;
$$;
CREATE TRIGGER import_batch_rows_guard_update
BEFORE UPDATE OR DELETE ON import_batch_rows
FOR EACH ROW EXECUTE FUNCTION guard_import_row_mutation();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['import_batches','import_batch_rows'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format(
      'CREATE POLICY tenant_scope ON %I USING (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid) WITH CHECK (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid)',
      t
    );
  END LOOP;
END $$;
