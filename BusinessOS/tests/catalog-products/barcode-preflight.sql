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
FROM codes c;
