CREATE FUNCTION reject_growth_payback_source_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'GrowthPayback source records are append-only';
END;
$$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'marketing_spend',
    'customer_acquisitions',
    'acquisition_attributions',
    'customer_monthly_economics'
  ] LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION reject_growth_payback_source_mutation()',
      t || '_append_only',
      t
    );
  END LOOP;
END $$;
