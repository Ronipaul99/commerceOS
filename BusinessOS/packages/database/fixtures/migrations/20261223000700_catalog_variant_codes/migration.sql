BEGIN;
LOCK TABLE catalog_variants IN SHARE ROW EXCLUSIVE MODE;

-- A single key arbitrates simultaneous SKU, primary and alternate claims.
CREATE TABLE catalog_variant_codes (
  tenant_id uuid NOT NULL,
  normalized_value varchar(48) NOT NULL,
  value varchar(48) NOT NULL,
  variant_id uuid,
  kind varchar(8) NOT NULL CHECK (kind IN ('SKU','PRIMARY','ALIAS','BLOCKED')),
  source varchar(16) NOT NULL CHECK (source IN ('SKU','INTERNAL','MANUFACTURER','LEGACY')),
  unit varchar(8) NOT NULL DEFAULT 'VARIANT' CHECK (unit='VARIANT'),
  assigned_version integer NOT NULL CHECK (assigned_version>=0),
  assigned_at timestamptz NOT NULL DEFAULT now(),
  retired_version integer,
  retired_at timestamptz,
  PRIMARY KEY (tenant_id,normalized_value),
  FOREIGN KEY (tenant_id,variant_id) REFERENCES catalog_variants(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK ((kind='BLOCKED')=(variant_id IS NULL)),
  CHECK ((retired_version IS NULL)=(retired_at IS NULL)),
  CHECK (normalized_value=upper(btrim(value) COLLATE "C"))
);
CREATE INDEX catalog_variant_codes_variant ON catalog_variant_codes(tenant_id,variant_id,kind);

-- Version zero denotes pre-migration history. Never rewrite catalog fields.
INSERT INTO catalog_variant_codes(tenant_id,normalized_value,value,variant_id,kind,source,assigned_version)
SELECT tenant_id,normalized_sku,normalized_sku,id,'SKU','SKU',0 FROM catalog_variants;

WITH review AS (
WITH codes AS (
  SELECT tenant_id,id,barcode,upper(btrim(barcode) COLLATE "C") AS code,
         count(*) OVER (PARTITION BY tenant_id,upper(btrim(barcode) COLLATE "C")) AS copies
  FROM catalog_variants
)
SELECT tenant_id,id AS variant_id,code,
  CASE WHEN code IS NULL OR code='' THEN 'BLANK'
       WHEN EXISTS (SELECT 1 FROM catalog_variants s WHERE s.tenant_id=c.tenant_id AND s.normalized_sku=c.code) THEN 'SKU'
       WHEN copies>1 THEN 'DUPLICATE'
       WHEN barcode COLLATE "C" !~ '^[!-~]{1,48}$' OR code LIKE 'AMV-%' THEN 'UNSUPPORTED'
       ELSE 'READY' END AS review
FROM codes c
)
INSERT INTO catalog_variant_codes(tenant_id,normalized_value,value,variant_id,kind,source,assigned_version,retired_version,retired_at)
SELECT DISTINCT v.tenant_id,r.code,CASE WHEN r.review='READY' THEN v.barcode ELSE r.code END,
       CASE WHEN r.review='READY' THEN v.id END,
       CASE WHEN r.review='READY' THEN 'PRIMARY' ELSE 'BLOCKED' END,'LEGACY',0,
       CASE WHEN r.review='READY' AND v.status='ARCHIVED' THEN 0 END,
       CASE WHEN r.review='READY' AND v.status='ARCHIVED' THEN now() END
FROM review r JOIN catalog_variants v ON v.tenant_id=r.tenant_id AND v.id=r.variant_id
WHERE r.review NOT IN ('BLANK','SKU')
ON CONFLICT (tenant_id,normalized_value) DO NOTHING;

CREATE FUNCTION catalog_claim_variant_codes() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  revision integer;
  code text := upper(btrim(NEW.barcode) COLLATE "C");
BEGIN
  SELECT version INTO STRICT revision FROM catalog_products WHERE tenant_id=NEW.tenant_id AND id=NEW.product_id;
  IF TG_OP='INSERT' THEN
    INSERT INTO catalog_variant_codes(tenant_id,normalized_value,value,variant_id,kind,source,assigned_version)
    VALUES(NEW.tenant_id,NEW.normalized_sku,NEW.normalized_sku,NEW.id,'SKU','SKU',revision);
  ELSIF NEW.normalized_sku<>OLD.normalized_sku THEN
    RAISE EXCEPTION 'Immutable SKU' USING ERRCODE='P0302';
  END IF;

  IF NEW.status='ARCHIVED' THEN
    UPDATE catalog_variant_codes SET retired_at=now(),retired_version=revision
    WHERE tenant_id=NEW.tenant_id AND variant_id=NEW.id AND kind IN ('PRIMARY','ALIAS') AND retired_at IS NULL;
    IF TG_OP='UPDATE' THEN RETURN NEW; END IF;
  END IF;
  IF TG_OP='UPDATE' AND NEW.barcode IS NOT DISTINCT FROM OLD.barcode THEN RETURN NEW; END IF;
  IF NEW.barcode IS NOT NULL AND (NEW.barcode COLLATE "C" !~ '^[!-~]{1,48}$'
     OR (code LIKE 'AMV-%' AND NEW.barcode COLLATE "C" !~ '^AMV-[0-9A-F]{20}$')) THEN
    RAISE EXCEPTION 'Invalid barcode format' USING ERRCODE='P0302';
  END IF;
  UPDATE catalog_variant_codes SET retired_at=now(),retired_version=revision
  WHERE tenant_id=NEW.tenant_id AND variant_id=NEW.id AND kind='PRIMARY' AND retired_at IS NULL
    AND normalized_value IS DISTINCT FROM code;
  IF NEW.barcode IS NOT NULL THEN
    INSERT INTO catalog_variant_codes(tenant_id,normalized_value,value,variant_id,kind,source,assigned_version,retired_version,retired_at)
    VALUES(NEW.tenant_id,code,NEW.barcode,NEW.id,'PRIMARY',
      CASE WHEN code LIKE 'AMV-%' THEN 'INTERNAL' ELSE 'MANUFACTURER' END,revision,
      CASE WHEN NEW.status='ARCHIVED' THEN revision END, CASE WHEN NEW.status='ARCHIVED' THEN now() END)
    ON CONFLICT(tenant_id,normalized_value) DO UPDATE SET value=EXCLUDED.value
    WHERE catalog_variant_codes.variant_id=NEW.id AND catalog_variant_codes.kind='PRIMARY'
      AND catalog_variant_codes.retired_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Barcode reserved' USING ERRCODE='23505',CONSTRAINT='catalog_variant_codes_pkey'; END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER catalog_claim_variant_codes AFTER INSERT OR UPDATE OF normalized_sku,barcode,status
ON catalog_variants FOR EACH ROW EXECUTE FUNCTION catalog_claim_variant_codes();
COMMIT;
