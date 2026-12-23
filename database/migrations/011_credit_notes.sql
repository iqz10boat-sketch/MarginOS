CREATE TABLE credit_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  invoice_id uuid NOT NULL,
  vendor_id uuid NOT NULL,
  purchase_order_id uuid NOT NULL,
  credit_number varchar(80) NOT NULL,
  normalized_credit_number varchar(80) NOT NULL,
  credit_date date NOT NULL,
  currency char(3) NOT NULL,
  subtotal numeric(18,2) NOT NULL CHECK (subtotal>=0),
  tax_total numeric(18,2) NOT NULL CHECK (tax_total>=0),
  total_amount numeric(18,2) NOT NULL CHECK (total_amount>=0),
  reason varchar(1000) NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','posted','void')),
  created_by uuid REFERENCES users(id),
  posted_by uuid REFERENCES users(id),
  posted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,invoice_id,normalized_credit_number),
  FOREIGN KEY (tenant_id,invoice_id) REFERENCES invoices(tenant_id,id),
  FOREIGN KEY (tenant_id,purchase_order_id,vendor_id) REFERENCES purchase_orders(tenant_id,id,vendor_id),
  CHECK ((status='posted' AND posted_by IS NOT NULL AND posted_at IS NOT NULL) OR status<>'posted')
);
CREATE INDEX credit_notes_invoice_idx ON credit_notes(tenant_id,invoice_id,status,created_at);

CREATE TABLE credit_note_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  credit_note_id uuid NOT NULL,
  invoice_line_id uuid NOT NULL,
  purchase_order_line_id uuid NOT NULL,
  description varchar(240) NOT NULL,
  quantity numeric(18,4) NOT NULL CHECK (quantity>0),
  unit_price numeric(18,4) NOT NULL CHECK (unit_price>=0),
  tax_amount numeric(18,2) NOT NULL DEFAULT 0 CHECK (tax_amount>=0),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id,credit_note_id) REFERENCES credit_notes(tenant_id,id),
  FOREIGN KEY (tenant_id,invoice_line_id) REFERENCES invoice_lines(tenant_id,id),
  FOREIGN KEY (tenant_id,purchase_order_line_id) REFERENCES purchase_order_lines(tenant_id,id)
);
CREATE INDEX credit_note_lines_parent_idx ON credit_note_lines(tenant_id,credit_note_id);
CREATE INDEX credit_note_lines_invoice_line_idx ON credit_note_lines(tenant_id,invoice_line_id);

CREATE FUNCTION guard_credit_note_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE parent_status text;
BEGIN
  IF TG_OP='DELETE' THEN
    IF OLD.status='posted' THEN RAISE EXCEPTION 'posted credit notes are immutable'; END IF;
    RETURN OLD;
  END IF;
  IF OLD.status='posted' THEN
    RAISE EXCEPTION 'posted credit notes are immutable';
  END IF;
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.invoice_id IS DISTINCT FROM OLD.invoice_id
     OR NEW.vendor_id IS DISTINCT FROM OLD.vendor_id
     OR NEW.purchase_order_id IS DISTINCT FROM OLD.purchase_order_id
     OR NEW.credit_number IS DISTINCT FROM OLD.credit_number
     OR NEW.normalized_credit_number IS DISTINCT FROM OLD.normalized_credit_number
     OR NEW.credit_date IS DISTINCT FROM OLD.credit_date
     OR NEW.currency IS DISTINCT FROM OLD.currency THEN
    RAISE EXCEPTION 'credit note commercial identity is immutable';
  END IF;
  IF NOT ((OLD.status='draft' AND NEW.status IN ('posted','void'))) THEN
    RAISE EXCEPTION 'invalid credit note status transition';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER credit_notes_guard_mutation
BEFORE UPDATE OR DELETE ON credit_notes
FOR EACH ROW EXECUTE FUNCTION guard_credit_note_mutation();

CREATE FUNCTION guard_credit_note_line_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE parent_status text; target_tenant uuid; target_id uuid;
BEGIN
  IF TG_OP='DELETE' THEN target_tenant:=OLD.tenant_id;target_id:=OLD.credit_note_id;
  ELSE target_tenant:=NEW.tenant_id;target_id:=NEW.credit_note_id; END IF;
  SELECT status INTO parent_status FROM credit_notes WHERE tenant_id=target_tenant AND id=target_id;
  IF parent_status='posted' THEN RAISE EXCEPTION 'lines in posted credit notes are immutable'; END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END;
$$;
CREATE TRIGGER credit_note_lines_guard_mutation
BEFORE INSERT OR UPDATE OR DELETE ON credit_note_lines
FOR EACH ROW EXECUTE FUNCTION guard_credit_note_line_mutation();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['credit_notes','credit_note_lines'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format(
      'CREATE POLICY tenant_scope ON %I USING (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid) WITH CHECK (tenant_id=nullif(current_setting(''app.tenant_id'',true),'''')::uuid)',
      t
    );
  END LOOP;
END $$;
