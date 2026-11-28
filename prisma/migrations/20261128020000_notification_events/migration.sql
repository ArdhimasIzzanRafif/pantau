-- Invalidation signals only: no business records, quantities or statuses change.
-- PostgreSQL delivers NOTIFY after COMMIT and discards it on ROLLBACK. Identical
-- signals within one transaction are coalesced into one notification per business.
BEGIN;
CREATE FUNCTION pantau_notify_notification_change() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE business_id text;
BEGIN
  IF TG_TABLE_NAME = 'Organization' THEN
    IF TG_OP = 'DELETE' THEN business_id := OLD.id;
    ELSE business_id := NEW.id; END IF;
  ELSIF TG_TABLE_NAME = 'UserLocation' THEN
    IF TG_OP = 'DELETE' THEN
      SELECT "organizationId" INTO business_id FROM "OrganizationUser" WHERE id = OLD."orgUserId";
    ELSE
      SELECT "organizationId" INTO business_id FROM "OrganizationUser" WHERE id = NEW."orgUserId";
    END IF;
  ELSE
    IF TG_OP = 'DELETE' THEN business_id := OLD."organizationId";
    ELSE business_id := NEW."organizationId"; END IF;
  END IF;
  IF business_id IS NOT NULL THEN
    PERFORM pg_notify('pantau_notification_changes', business_id);
  END IF;
  RETURN NULL;
END;
$$;

DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'Alert', 'StockTransfer', 'PurchaseRequest', 'PurchaseOrder', 'StockBalance',
    'InventoryLocationSetting', 'StockOpname', 'GoodsReceipt', 'Location',
    'OrganizationUser', 'UserLocation'
  ] LOOP
    EXECUTE format('CREATE TRIGGER pantau_notification_change AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION pantau_notify_notification_change()', table_name);
  END LOOP;
END;
$$;

-- Activity timestamps are intentionally excluded so reads/heartbeats don't
-- produce another signal and turn an invalidation into a refresh loop.
CREATE TRIGGER pantau_notification_change
AFTER UPDATE OF status, "rolePermissions" ON "Organization"
FOR EACH ROW EXECUTE FUNCTION pantau_notify_notification_change();
COMMIT;
