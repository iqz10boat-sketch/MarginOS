ALTER TABLE vendor_contracts
  ADD CONSTRAINT vendor_contracts_tenant_id_vendor_unique UNIQUE (tenant_id,id,vendor_id);

ALTER TABLE contract_rates
  ADD CONSTRAINT contract_rates_tenant_id_id_unique UNIQUE (tenant_id,id);

ALTER TABLE purchase_orders
  ADD COLUMN contract_id uuid;

ALTER TABLE purchase_orders
  ADD CONSTRAINT purchase_orders_tenant_contract_vendor_fkey
  FOREIGN KEY (tenant_id,contract_id,vendor_id)
  REFERENCES vendor_contracts(tenant_id,id,vendor_id);

ALTER TABLE purchase_order_lines
  ADD COLUMN contract_rate_id uuid,
  ADD COLUMN contract_unit_rate numeric(18,4),
  ADD COLUMN contract_rate_code varchar(80),
  ADD COLUMN contract_rate_unit varchar(40);

ALTER TABLE purchase_order_lines
  ADD CONSTRAINT purchase_order_lines_tenant_contract_rate_fkey
  FOREIGN KEY (tenant_id,contract_rate_id)
  REFERENCES contract_rates(tenant_id,id);

ALTER TABLE purchase_order_lines
  ADD CONSTRAINT purchase_order_lines_contract_snapshot_complete
  CHECK (
    (contract_rate_id IS NULL AND contract_unit_rate IS NULL AND contract_rate_code IS NULL AND contract_rate_unit IS NULL)
    OR
    (contract_rate_id IS NOT NULL AND contract_unit_rate IS NOT NULL AND contract_rate_code IS NOT NULL AND contract_rate_unit IS NOT NULL)
  );

CREATE FUNCTION guard_contract_rate_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  contract_status text;
  contract_from date;
  contract_to date;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.tenant_id::text || ':' || NEW.contract_id::text || ':' || NEW.rate_code,0));
  SELECT status,valid_from,valid_to INTO contract_status,contract_from,contract_to
    FROM vendor_contracts
   WHERE tenant_id=NEW.tenant_id AND id=NEW.contract_id
   FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'contract rate parent contract not found'; END IF;
  IF contract_status<>'draft' THEN RAISE EXCEPTION 'rates can only be added to draft contracts'; END IF;
  IF NEW.effective_from<contract_from OR (contract_to IS NOT NULL AND (NEW.effective_to IS NULL OR NEW.effective_to>contract_to)) THEN
    RAISE EXCEPTION 'rate effective dates must be within the parent contract validity'; 
  END IF;
  IF EXISTS (
    SELECT 1 FROM contract_rates r
     WHERE r.tenant_id=NEW.tenant_id AND r.contract_id=NEW.contract_id AND r.rate_code=NEW.rate_code
       AND daterange(r.effective_from,COALESCE(r.effective_to,'infinity'::date),'[]')
           && daterange(NEW.effective_from,COALESCE(NEW.effective_to,'infinity'::date),'[]')
  ) THEN
    RAISE EXCEPTION 'contract rate effective dates overlap for this rate code';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER contract_rates_validate_insert
BEFORE INSERT ON contract_rates
FOR EACH ROW EXECUTE FUNCTION guard_contract_rate_insert();

CREATE FUNCTION reject_contract_rate_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'contract rate rows are append-only; create a new effective-dated rate';
END;
$$;
CREATE TRIGGER contract_rates_append_only
BEFORE UPDATE OR DELETE ON contract_rates
FOR EACH ROW EXECUTE FUNCTION reject_contract_rate_mutation();

CREATE FUNCTION guard_purchase_order_contract_rate() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  parent_contract uuid;
  parent_vendor uuid;
  order_currency char(3);
  order_date_value date;
  rate_row contract_rates%ROWTYPE;
BEGIN
  IF NEW.contract_rate_id IS NULL THEN
    IF NEW.contract_unit_rate IS NOT NULL OR NEW.contract_rate_code IS NOT NULL OR NEW.contract_rate_unit IS NOT NULL THEN
      RAISE EXCEPTION 'contract rate snapshot requires contract_rate_id';
    END IF;
    RETURN NEW;
  END IF;
  SELECT contract_id,vendor_id,currency,order_date
    INTO parent_contract,parent_vendor,order_currency,order_date_value
    FROM purchase_orders
   WHERE tenant_id=NEW.tenant_id AND id=NEW.purchase_order_id
   FOR SHARE;
  IF NOT FOUND OR parent_contract IS NULL THEN
    RAISE EXCEPTION 'purchase order has no linked contract';
  END IF;
  SELECT * INTO rate_row FROM contract_rates
   WHERE tenant_id=NEW.tenant_id AND id=NEW.contract_rate_id
   FOR SHARE;
  IF NOT FOUND OR rate_row.contract_id<>parent_contract THEN
    RAISE EXCEPTION 'contract rate does not belong to the purchase order contract';
  END IF;
  IF order_date_value<rate_row.effective_from OR (rate_row.effective_to IS NOT NULL AND order_date_value>rate_row.effective_to) THEN
    RAISE EXCEPTION 'contract rate is not effective on the purchase order date';
  END IF;
  IF NEW.contract_unit_rate<>rate_row.unit_rate OR NEW.contract_rate_code<>rate_row.rate_code OR NEW.contract_rate_unit<>rate_row.unit THEN
    RAISE EXCEPTION 'contract rate snapshot does not match the selected contract rate';
  END IF;
  IF NEW.unit_price<>rate_row.unit_rate THEN
    RAISE EXCEPTION 'purchase order unit price must match the selected contract rate';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER purchase_order_lines_contract_rate_guard
BEFORE INSERT OR UPDATE OF contract_rate_id,contract_unit_rate,contract_rate_code,contract_rate_unit,unit_price
ON purchase_order_lines
FOR EACH ROW EXECUTE FUNCTION guard_purchase_order_contract_rate();

CREATE FUNCTION guard_vendor_contract_status() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.vendor_id<>OLD.vendor_id OR NEW.contract_number<>OLD.contract_number
     OR NEW.valid_from<>OLD.valid_from OR NEW.valid_to IS DISTINCT FROM OLD.valid_to
     OR NEW.currency<>OLD.currency THEN
    RAISE EXCEPTION 'contract terms are immutable after creation';
  END IF;
  IF NEW.status=OLD.status THEN RETURN NEW; END IF;
  IF NOT (
    (OLD.status='draft' AND NEW.status='active')
    OR (OLD.status='active' AND NEW.status IN ('expired','terminated'))
  ) THEN
    RAISE EXCEPTION 'invalid vendor contract status transition';
  END IF;
  IF OLD.status='draft' AND NEW.status='active' AND NOT EXISTS (
    SELECT 1 FROM contract_rates r WHERE r.tenant_id=OLD.tenant_id AND r.contract_id=OLD.id
  ) THEN
    RAISE EXCEPTION 'contract must have at least one effective-dated rate before activation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER vendor_contract_status_guard
BEFORE UPDATE ON vendor_contracts
FOR EACH ROW EXECUTE FUNCTION guard_vendor_contract_status();
