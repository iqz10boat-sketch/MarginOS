CREATE OR REPLACE FUNCTION guard_import_row_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  old_status text;
  new_status text;
BEGIN
  IF TG_OP='INSERT' THEN
    SELECT status INTO new_status
      FROM import_batches
     WHERE tenant_id=NEW.tenant_id AND id=NEW.batch_id;
    IF new_status='committed' THEN
      RAISE EXCEPTION 'rows in committed import batches are immutable';
    END IF;
    RETURN NEW;
  ELSIF TG_OP='UPDATE' THEN
    IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
       OR NEW.batch_id IS DISTINCT FROM OLD.batch_id
       OR NEW.row_number IS DISTINCT FROM OLD.row_number THEN
      RAISE EXCEPTION 'staged import row identity is immutable';
    END IF;
    SELECT status INTO old_status
      FROM import_batches
     WHERE tenant_id=OLD.tenant_id AND id=OLD.batch_id;
    SELECT status INTO new_status
      FROM import_batches
     WHERE tenant_id=NEW.tenant_id AND id=NEW.batch_id;
    IF old_status='committed' OR new_status='committed' THEN
      RAISE EXCEPTION 'rows in committed import batches are immutable';
    END IF;
    RETURN NEW;
  ELSE
    SELECT status INTO old_status
      FROM import_batches
     WHERE tenant_id=OLD.tenant_id AND id=OLD.batch_id;
    IF old_status='committed' THEN
      RAISE EXCEPTION 'rows in committed import batches are immutable';
    END IF;
    RETURN OLD;
  END IF;
END;
$$;
DROP TRIGGER IF EXISTS import_batch_rows_guard_update ON import_batch_rows;
CREATE TRIGGER import_batch_rows_guard_mutation
BEFORE INSERT OR UPDATE OR DELETE ON import_batch_rows
FOR EACH ROW EXECUTE FUNCTION guard_import_row_mutation();
