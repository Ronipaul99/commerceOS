SELECT pg_advisory_xact_lock(20261203000401);
CREATE TEMP TABLE pilot_inputs ON COMMIT DROP AS
SELECT :'tenant_a'::uuid AS tenant_a, :'tenant_b'::uuid AS tenant_b,
  (SELECT e.user_id FROM user_verified_emails e JOIN users u ON e.user_id=u.id
   WHERE e.address_digest=decode(:'owner_digest','hex') AND u.status='ACTIVE') AS owner_id,
  (SELECT e.user_id FROM user_verified_emails e JOIN users u ON e.user_id=u.id
   WHERE e.address_digest=decode(:'staff_digest','hex') AND u.status='ACTIVE') AS staff_id;
DO $$ BEGIN
  IF EXISTS (SELECT FROM pilot_inputs WHERE owner_id IS NULL OR staff_id IS NULL OR owner_id=staff_id) THEN
    RAISE EXCEPTION 'Both approved staging accounts must exist and have verified emails';
  END IF;
  IF EXISTS (SELECT FROM tenants t CROSS JOIN pilot_inputs p WHERE t.id IN (p.tenant_a,p.tenant_b)
    AND t.display_name<>CASE WHEN t.id=p.tenant_a THEN 'M02.04 Test Tenant A' ELSE 'M02.04 Test Tenant B' END) THEN
    RAISE EXCEPTION 'Refusing to reuse an existing non-pilot tenant';
  END IF;
  IF EXISTS (SELECT FROM tenant_memberships m CROSS JOIN pilot_inputs p WHERE m.tenant_id IN (p.tenant_a,p.tenant_b)
    AND NOT ((m.kind='OWNER' AND m.user_id=p.owner_id) OR (m.kind='MEMBER' AND m.user_id=p.staff_id AND m.tenant_id=p.tenant_a))) THEN
    RAISE EXCEPTION 'Unexpected role pilot membership';
  END IF;
END $$;

INSERT INTO tenants(id,display_name)
SELECT tenant_a,'M02.04 Test Tenant A' FROM pilot_inputs UNION ALL
SELECT tenant_b,'M02.04 Test Tenant B' FROM pilot_inputs ON CONFLICT (id) DO NOTHING;
INSERT INTO tenant_memberships(id,tenant_id,user_id,kind,verified_at)
SELECT gen_random_uuid(),tenant_a,owner_id,'OWNER',now() FROM pilot_inputs UNION ALL
SELECT gen_random_uuid(),tenant_a,staff_id,'MEMBER',now() FROM pilot_inputs UNION ALL
SELECT gen_random_uuid(),tenant_b,owner_id,'OWNER',now() FROM pilot_inputs ON CONFLICT (tenant_id,user_id) DO NOTHING;

CREATE TEMP TABLE pilot_branches ON COMMIT DROP AS
SELECT tenant_a AS tenant_id,'A1'::text AS code,true AS is_default,gen_random_uuid() AS branch_id,gen_random_uuid() AS location_id FROM pilot_inputs UNION ALL
SELECT tenant_a,'A2',false,gen_random_uuid(),gen_random_uuid() FROM pilot_inputs UNION ALL
SELECT tenant_b,'B1',true,gen_random_uuid(),gen_random_uuid() FROM pilot_inputs;
WITH created AS (
  INSERT INTO branches(id,tenant_id,code,name,is_default,primary_location_id,fulfillment_origin_id)
  SELECT branch_id,tenant_id,code,'Test Branch '||code,is_default,location_id,location_id FROM pilot_branches
  ON CONFLICT (tenant_id,code) DO NOTHING RETURNING id, tenant_id, primary_location_id
)
INSERT INTO stock_locations(id,tenant_id,branch_id,code,name,kind)
SELECT primary_location_id,tenant_id,id,'MAIN','Test Storage','WAREHOUSE' FROM created;

INSERT INTO cash_registers(id,tenant_id,branch_id,stock_location_id,code,name)
SELECT gen_random_uuid(),b.tenant_id,b.id,b.primary_location_id,'TEST','Test Register'
FROM branches b JOIN pilot_branches p ON b.tenant_id=p.tenant_id AND b.code=p.code
ON CONFLICT (tenant_id,branch_id,code) DO NOTHING;

DO $$ BEGIN
  IF (SELECT count(*) FROM tenant_memberships m CROSS JOIN pilot_inputs p WHERE m.tenant_id IN (p.tenant_a,p.tenant_b) AND m.status='ACTIVE') <> 3 THEN
    RAISE EXCEPTION 'Unexpected pilot membership state';
  END IF;
  IF (SELECT count(*) FROM branches b JOIN pilot_branches p ON b.tenant_id=p.tenant_id AND b.code=p.code
    WHERE b.status='ACTIVE' AND b.is_default=p.is_default) <> 3 THEN
    RAISE EXCEPTION 'Unexpected pilot branch state';
  END IF;
END $$;
