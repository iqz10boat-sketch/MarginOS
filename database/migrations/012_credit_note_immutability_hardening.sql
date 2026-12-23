CREATE OR REPLACE FUNCTION guard_credit_note_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    IF OLD.status='posted' THEN RAISE EXCEPTION 'posted credit notes are immutable'; END IF;
    RETURN OLD;
  END IF;
  IF OLD.status='posted' THEN RAISE EXCEPTION 'posted credit notes are immutable'; END IF;
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.invoice_id IS DISTINCT FROM OLD.invoice_id
     OR NEW.vendor_id IS DISTINCT FROM OLD.vendor_id
     OR NEW.purchase_order_id IS DISTINCT FROM OLD.purchase_order_id
     OR NEW.credit_number IS DISTINCT FROM OLD.credit_number
     OR NEW.normalized_credit_number IS DISTINCT FROM OLD.normalized_credit_number
     OR NEW.credit_date IS DISTINCT FROM OLD.credit_date
     OR NEW.currency IS DISTINCT FROM OLD.currency
     OR NEW.subtotal IS DISTINCT FROM OLD.subtotal
     OR NEW.tax_total IS DISTINCT FROM OLD.tax_total
     OR NEW.total_amount IS DISTINCT FROM OLD.total_amount
     OR NEW.reason IS DISTINCT FROM OLD.reason
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'credit note content is immutable after draft creation';
  END IF;
  IF NOT (OLD.status='draft' AND NEW.status IN ('posted','void')) THEN
    RAISE EXCEPTION 'invalid credit note status transition';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION guard_credit_note_line_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  parent_status text;
  target_tenant uuid;
  target_note uuid;
BEGIN
  IF TG_OP='DELETE' THEN
    target_tenant:=OLD.tenant_id;
    target_note:=OLD.credit_note_id;
  ELSE
    target_tenant:=NEW.tenant_id;
    target_note:=NEW.credit_note_id;
  END IF;
  SELECT status INTO parent_status FROM credit_notes
   WHERE tenant_id=target_tenant AND id=target_note;
  IF TG_OP='INSERT' THEN
    IF parent_status<>'draft' THEN RAISE EXCEPTION 'only draft credit notes can receive lines'; END IF;
    RETURN NEW;
  ELSIF TG_OP='UPDATE' THEN
    IF parent_status<>'draft' THEN RAISE EXCEPTION 'lines in posted or void credit notes are immutable'; END IF;
    IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
       OR NEW.credit_note_id IS DISTINCT FROM OLD.credit_note_id
       OR NEW.invoice_line_id IS DISTINCT FROM OLD.invoice_line_id
       OR NEW.purchase_order_line_id IS DISTINCT FROM OLD.purchase_order_line_id THEN
      RAISE EXCEPTION 'credit note line identity is immutable';
    END IF;
    RETURN NEW;
  ELSE
    IF parent_status='posted' THEN RAISE EXCEPTION 'lines in posted credit notes are immutable'; END IF;
    RETURN OLD;
  END IF;
END;
$$;
