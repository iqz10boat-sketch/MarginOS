-- UUID generation is built into supported PostgreSQL versions; no extension is required.

CREATE TABLE tenants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar(120) NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','closed')),
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email varchar(254) NOT NULL UNIQUE,
  password_hash text NOT NULL,
  display_name varchar(160) NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled','locked')),
  password_changed_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE memberships (
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  user_id uuid NOT NULL REFERENCES users(id),
  role text NOT NULL CHECK (role IN ('platform_admin','tenant_owner','finance_admin','finance_reviewer','operations_manager','analyst','auditor','viewer')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','invited','disabled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,user_id)
);

-- Global auth metadata is resolved before tenant context is known. Store only token hashes.
CREATE TABLE sessions (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  user_id uuid NOT NULL REFERENCES users(id),
  family_id uuid NOT NULL,
  refresh_token_hash char(64) NOT NULL UNIQUE,
  csrf_token_hash char(64) NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  replaced_by uuid REFERENCES sessions(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_family_idx ON sessions(family_id);
CREATE INDEX sessions_user_idx ON sessions(user_id,tenant_id);

CREATE TABLE audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  actor_id uuid REFERENCES users(id),
  action varchar(120) NOT NULL,
  resource_type varchar(80) NOT NULL,
  resource_id uuid,
  request_id varchar(100),
  outcome text NOT NULL DEFAULT 'success',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_events_tenant_time_idx ON audit_events(tenant_id,created_at DESC);
CREATE INDEX audit_events_resource_idx ON audit_events(tenant_id,resource_type,resource_id);

CREATE FUNCTION reject_audit_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_events is append-only';
END;
$$;
CREATE TRIGGER audit_events_no_update BEFORE UPDATE OR DELETE ON audit_events
FOR EACH ROW EXECUTE FUNCTION reject_audit_mutation();

CREATE TABLE idempotency_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  actor_id uuid NOT NULL REFERENCES users(id),
  operation varchar(100) NOT NULL,
  idempotency_key varchar(128) NOT NULL,
  request_hash char(64) NOT NULL,
  response_body jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE (tenant_id,actor_id,operation,idempotency_key)
);

CREATE TABLE vendors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  name varchar(160) NOT NULL,
  tax_id varchar(40),
  default_currency char(3) NOT NULL DEFAULT 'INR',
  email varchar(254),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id)
);
CREATE UNIQUE INDEX vendors_tax_id_unique ON vendors(tenant_id,lower(tax_id)) WHERE tax_id IS NOT NULL;

CREATE TABLE vendor_contracts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  vendor_id uuid NOT NULL,
  contract_number varchar(100) NOT NULL,
  valid_from date NOT NULL,
  valid_to date,
  currency char(3) NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','expired','terminated')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,vendor_id,contract_number),
  FOREIGN KEY (tenant_id,vendor_id) REFERENCES vendors(tenant_id,id),
  CHECK (valid_to IS NULL OR valid_to >= valid_from)
);

CREATE TABLE contract_rates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  contract_id uuid NOT NULL,
  rate_code varchar(80) NOT NULL,
  description varchar(240) NOT NULL,
  unit varchar(40) NOT NULL,
  unit_rate numeric(18,4) NOT NULL CHECK (unit_rate >= 0),
  effective_from date NOT NULL,
  effective_to date,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id,contract_id) REFERENCES vendor_contracts(tenant_id,id),
  CHECK (effective_to IS NULL OR effective_to >= effective_from)
);

CREATE TABLE purchase_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  vendor_id uuid NOT NULL,
  po_number varchar(80) NOT NULL,
  order_date date NOT NULL,
  currency char(3) NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed','cancelled')),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,id,vendor_id),
  UNIQUE (tenant_id,po_number),
  FOREIGN KEY (tenant_id,vendor_id) REFERENCES vendors(tenant_id,id)
);

CREATE TABLE purchase_order_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  purchase_order_id uuid NOT NULL,
  description varchar(240) NOT NULL,
  ordered_quantity numeric(18,4) NOT NULL CHECK (ordered_quantity > 0),
  unit_price numeric(18,4) NOT NULL CHECK (unit_price >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,id,purchase_order_id),
  FOREIGN KEY (tenant_id,purchase_order_id) REFERENCES purchase_orders(tenant_id,id)
);
CREATE INDEX purchase_order_lines_po_idx ON purchase_order_lines(tenant_id,purchase_order_id);

CREATE TABLE goods_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  purchase_order_id uuid NOT NULL,
  receipt_number varchar(80) NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'accepted' CHECK (status IN ('accepted','void')),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,id,purchase_order_id),
  UNIQUE (tenant_id,purchase_order_id,receipt_number),
  FOREIGN KEY (tenant_id,purchase_order_id) REFERENCES purchase_orders(tenant_id,id)
);

CREATE TABLE goods_receipt_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  goods_receipt_id uuid NOT NULL,
  purchase_order_id uuid NOT NULL,
  purchase_order_line_id uuid NOT NULL,
  accepted_quantity numeric(18,4) NOT NULL DEFAULT 0 CHECK (accepted_quantity >= 0),
  rejected_quantity numeric(18,4) NOT NULL DEFAULT 0 CHECK (rejected_quantity >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id,goods_receipt_id,purchase_order_id) REFERENCES goods_receipts(tenant_id,id,purchase_order_id),
  FOREIGN KEY (tenant_id,purchase_order_line_id,purchase_order_id) REFERENCES purchase_order_lines(tenant_id,id,purchase_order_id)
);

CREATE TABLE invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  vendor_id uuid NOT NULL,
  purchase_order_id uuid NOT NULL,
  invoice_number varchar(80) NOT NULL,
  normalized_invoice_number varchar(80) NOT NULL,
  invoice_date date NOT NULL,
  currency char(3) NOT NULL,
  subtotal numeric(18,2) NOT NULL CHECK (subtotal >= 0),
  tax_total numeric(18,2) NOT NULL DEFAULT 0 CHECK (tax_total >= 0),
  additional_charges numeric(18,2) NOT NULL DEFAULT 0 CHECK (additional_charges >= 0),
  total_amount numeric(18,2) NOT NULL CHECK (total_amount >= 0),
  status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','void','paid')),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  FOREIGN KEY (tenant_id,purchase_order_id,vendor_id) REFERENCES purchase_orders(tenant_id,id,vendor_id)
);
CREATE UNIQUE INDEX invoice_vendor_number_unique ON invoices(tenant_id,vendor_id,normalized_invoice_number);
CREATE INDEX invoices_tenant_date_idx ON invoices(tenant_id,invoice_date DESC);

CREATE TABLE invoice_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  invoice_id uuid NOT NULL,
  purchase_order_id uuid NOT NULL,
  purchase_order_line_id uuid NOT NULL,
  description varchar(240) NOT NULL,
  quantity numeric(18,4) NOT NULL CHECK (quantity > 0),
  unit_price numeric(18,4) NOT NULL CHECK (unit_price >= 0),
  tax_amount numeric(18,2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id,invoice_id) REFERENCES invoices(tenant_id,id),
  FOREIGN KEY (tenant_id,purchase_order_line_id,purchase_order_id) REFERENCES purchase_order_lines(tenant_id,id,purchase_order_id)
);
CREATE INDEX invoice_lines_invoice_idx ON invoice_lines(tenant_id,invoice_id);
CREATE INDEX invoice_lines_po_line_idx ON invoice_lines(tenant_id,purchase_order_line_id);

CREATE TABLE reconciliation_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  invoice_id uuid NOT NULL,
  initiated_by uuid REFERENCES users(id),
  status text NOT NULL CHECK (status IN ('matched','needs_review')),
  exception_count integer NOT NULL DEFAULT 0 CHECK (exception_count >= 0),
  exposure_amount numeric(18,2) NOT NULL DEFAULT 0 CHECK (exposure_amount >= 0),
  currency char(3) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id,invoice_id) REFERENCES invoices(tenant_id,id),
  UNIQUE (tenant_id,id)
);
CREATE INDEX reconciliation_invoice_idx ON reconciliation_runs(tenant_id,invoice_id,created_at DESC);

CREATE TABLE reconciliation_exceptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  run_id uuid NOT NULL,
  code varchar(80) NOT NULL,
  severity text NOT NULL CHECK (severity IN ('low','medium','high','critical')),
  expected_value text,
  actual_value text,
  difference_value text,
  exposure_value numeric(18,2),
  evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
  review_status text NOT NULL DEFAULT 'open' CHECK (review_status IN ('open','resolved','accepted_risk')),
  resolution_note text,
  reviewed_by uuid REFERENCES users(id),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id,run_id) REFERENCES reconciliation_runs(tenant_id,id)
);
CREATE INDEX reconciliation_exceptions_open_idx ON reconciliation_exceptions(tenant_id,review_status,created_at DESC);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'memberships','audit_events','idempotency_keys','vendors','vendor_contracts','contract_rates',
    'purchase_orders','purchase_order_lines','goods_receipts','goods_receipt_lines','invoices',
    'invoice_lines','reconciliation_runs','reconciliation_exceptions'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    IF t = 'memberships' THEN
      EXECUTE format(
        'CREATE POLICY tenant_scope ON %I USING (tenant_id = nullif(current_setting(''app.tenant_id'',true),'''')::uuid OR user_id = nullif(current_setting(''app.user_id'',true),'''')::uuid) WITH CHECK (tenant_id = nullif(current_setting(''app.tenant_id'',true),'''')::uuid)',
        t
      );
    ELSE
      EXECUTE format(
        'CREATE POLICY tenant_scope ON %I USING (tenant_id = nullif(current_setting(''app.tenant_id'',true),'''')::uuid) WITH CHECK (tenant_id = nullif(current_setting(''app.tenant_id'',true),'''')::uuid)',
        t
      );
    END IF;
  END LOOP;
END $$;
