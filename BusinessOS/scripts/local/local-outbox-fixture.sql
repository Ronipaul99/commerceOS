BEGIN;

CREATE SCHEMA IF NOT EXISTS m02_local_fixture;

CREATE OR REPLACE FUNCTION m02_local_fixture.mirror_tenant()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $body$
BEGIN
  INSERT INTO public.fixture_tenant(id, label)
  VALUES(NEW.id, NEW.display_name)
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$body$;

CREATE OR REPLACE FUNCTION m02_local_fixture.mirror_branch()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $body$
BEGIN
  INSERT INTO public.fixture_branch(id, tenant_id, code)
  VALUES(NEW.id, NEW.tenant_id, NEW.code)
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$body$;

CREATE OR REPLACE TRIGGER m02_local_outbox_tenant
AFTER INSERT ON public.tenants
FOR EACH ROW EXECUTE FUNCTION m02_local_fixture.mirror_tenant();

CREATE OR REPLACE TRIGGER m02_local_outbox_branch
AFTER INSERT ON public.branches
FOR EACH ROW EXECUTE FUNCTION m02_local_fixture.mirror_branch();

INSERT INTO public.fixture_tenant(id, label)
SELECT id, display_name FROM public.tenants
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.fixture_branch(id, tenant_id, code)
SELECT id, tenant_id, code FROM public.branches
ON CONFLICT (id) DO NOTHING;

COMMIT;
