-- Waste quantities are typed by authorised employees. The weighbridge is no longer used; its table and past records are kept.
SELECT set_config('ops.action', 'migration', true);

-- ───────────── configurable lists ─────────────
CREATE TABLE ops.waste_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE CHECK (btrim(code) <> ''), name_ar text NOT NULL CHECK (btrim(name_ar) <> ''), name_fr text NOT NULL CHECK (btrim(name_fr) <> ''), name_en text NOT NULL CHECK (btrim(name_en) <> ''),
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')), official boolean NOT NULL DEFAULT false, position int NOT NULL DEFAULT 100, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
-- The five types that tours already used, so that existing tours keep their meaning. "official" stays false until the institution supplies its list.
INSERT INTO ops.waste_categories (code, name_ar, name_fr, name_en, position) VALUES
 ('household', 'نفايات منزلية', 'Ordures ménagères', 'Household waste', 1), ('bulky', 'نفايات ضخمة', 'Encombrants', 'Bulky waste', 2), ('green', 'نفايات خضراء', 'Déchets verts', 'Green waste', 3),
 ('inert', 'نفايات هامدة', 'Déchets inertes', 'Inert waste', 4), ('mixed', 'نفايات مختلطة', 'Déchets mélangés', 'Mixed waste', 5);
CREATE TABLE ops.unloading_centers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, name_ar text NOT NULL CHECK (btrim(name_ar) <> ''), name_fr text NOT NULL DEFAULT '', commune_id text REFERENCES geo.communes,
  geom geometry(Point,4326), location_source text NOT NULL DEFAULT 'UNKNOWN' CHECK (location_source IN ('MOBILE_GPS','MANUAL','UNKNOWN')), status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')), notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), CHECK ((geom IS NULL) = (location_source = 'UNKNOWN')));

-- ───────────── waste records ─────────────
DROP VIEW api.waste;
ALTER TABLE ops.waste_records DROP CONSTRAINT waste_records_quantity_check, DROP CONSTRAINT waste_records_unit_check, DROP CONSTRAINT waste_records_kind_check;
ALTER TABLE ops.waste_records
  ALTER COLUMN tour_id DROP NOT NULL, ALTER COLUMN quantity TYPE numeric(12,3), ALTER COLUMN kind SET DEFAULT 'MANUAL',
  ADD COLUMN ref text UNIQUE, ADD COLUMN category_id uuid REFERENCES ops.waste_categories, ADD COLUMN center_id uuid REFERENCES ops.unloading_centers, ADD COLUMN vehicle_id uuid REFERENCES ops.vehicles, ADD COLUMN driver_id uuid REFERENCES ops.employees,
  ADD COLUMN commune_id text REFERENCES geo.communes, ADD COLUMN sector_id uuid REFERENCES ops.sectors, ADD COLUMN notes text NOT NULL DEFAULT '',
  ADD COLUMN status text NOT NULL DEFAULT 'RECORDED' CHECK (status IN ('RECORDED','APPROVED','VOID')), ADD COLUMN approved_by uuid REFERENCES auth.users, ADD COLUMN approved_at timestamptz, ADD COLUMN edited_by uuid REFERENCES auth.users, ADD COLUMN void_reason text NOT NULL DEFAULT '',
  ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(), ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now(),
  -- One unit for every calculation. A volume (past records only) has no weight, and none is invented.
  ADD COLUMN quantity_kg numeric(12,3) GENERATED ALWAYS AS (CASE unit WHEN 'kg' THEN quantity WHEN 't' THEN quantity * 1000 END) STORED,
  ADD CONSTRAINT waste_records_kind_check CHECK (kind IN ('MANUAL','ESTIMATED','MEASURED','WEIGHBRIDGE')), ADD CONSTRAINT waste_records_unit_check CHECK (unit IN ('kg','t','m3')),
  ADD CONSTRAINT waste_records_quantity_check CHECK (quantity > 0 AND quantity <= CASE unit WHEN 'kg' THEN 100000 ELSE 100 END),
  ADD CONSTRAINT waste_manual_is_complete CHECK (kind <> 'MANUAL' OR (unit IN ('kg','t') AND num_nulls(category_id, center_id, vehicle_id) = 0)),
  ADD CONSTRAINT waste_approval_complete CHECK ((status = 'APPROVED') <= (approved_by IS NOT NULL AND approved_at IS NOT NULL)), ADD CONSTRAINT waste_void_reason CHECK (status <> 'VOID' OR btrim(void_reason) <> ''),
  ADD CONSTRAINT waste_no_self_approval CHECK (approved_by IS NULL OR (approved_by <> created_by AND approved_by IS DISTINCT FROM edited_by));
DO $$ DECLARE r record; BEGIN
  FOR r IN SELECT w.id, w.at, t.vehicle_id v, t.driver_id d, t.sector_id s, x.commune_id c, k.id k FROM ops.waste_records w JOIN ops.collection_tours t ON t.id = w.tour_id JOIN ops.sectors x ON x.id = t.sector_id LEFT JOIN ops.waste_categories k ON k.code = t.waste_type ORDER BY w.at, w.id LOOP
    UPDATE ops.waste_records SET ref = ops.next_ref('DCH-' || to_char(r.at AT TIME ZONE 'Africa/Algiers', 'YYYY'), 5), vehicle_id = r.v, driver_id = r.d, sector_id = r.s, commune_id = r.c, category_id = r.k, created_at = r.at WHERE id = r.id;
  END LOOP; END $$;
ALTER TABLE ops.waste_records ALTER COLUMN ref SET NOT NULL;
CREATE INDEX waste_at_ix ON ops.waste_records (at); CREATE INDEX waste_vehicle_ix ON ops.waste_records (vehicle_id, at);

-- ───────────── corrections: an approved record changes only through a request approved by someone else ─────────────
CREATE TABLE ops.waste_corrections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), ref text NOT NULL UNIQUE, waste_id uuid NOT NULL REFERENCES ops.waste_records, kind text NOT NULL CHECK (kind IN ('CHANGE','VOID')), before jsonb NOT NULL, after jsonb NOT NULL DEFAULT '{}', reason text NOT NULL CHECK (btrim(reason) <> ''),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED')), requested_by uuid NOT NULL REFERENCES auth.users, decided_by uuid REFERENCES auth.users, decided_at timestamptz, decision_note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT correction_no_self_approval CHECK (decided_by IS NULL OR decided_by <> requested_by), CHECK ((status = 'PENDING') = (decided_by IS NULL)), CHECK (status <> 'REJECTED' OR btrim(decision_note) <> ''));
CREATE UNIQUE INDEX correction_one_pending ON ops.waste_corrections (waste_id) WHERE status = 'PENDING';
CREATE FUNCTION ops.correction_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF OLD.status <> 'PENDING' OR ROW(NEW.waste_id, NEW.kind, NEW.before, NEW.after, NEW.reason, NEW.requested_by) IS DISTINCT FROM ROW(OLD.waste_id, OLD.kind, OLD.before, OLD.after, OLD.reason, OLD.requested_by) THEN RAISE EXCEPTION 'CORRECTION_DECIDED' USING ERRCODE = 'P0001'; END IF;
  RETURN NEW; END $$;
CREATE TRIGGER correction_guard BEFORE UPDATE ON ops.waste_corrections FOR EACH ROW EXECUTE FUNCTION ops.correction_guard();

CREATE FUNCTION ops.waste_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE c uuid := nullif(current_setting('ops.correction', true), '')::uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.kind <> 'MANUAL' OR NEW.weighbridge_id IS NOT NULL THEN RAISE EXCEPTION 'WEIGHBRIDGE_DISABLED' USING ERRCODE = 'P0001'; END IF;
    IF NEW.status <> 'RECORDED' THEN RAISE EXCEPTION 'INVALID_TRANSITION' USING ERRCODE = 'P0001'; END IF;
    RETURN NEW;
  END IF;
  IF ROW(NEW.ref, NEW.kind, NEW.weighbridge_id, NEW.created_by, NEW.created_at) IS DISTINCT FROM ROW(OLD.ref, OLD.kind, OLD.weighbridge_id, OLD.created_by, OLD.created_at) THEN RAISE EXCEPTION 'WASTE_LOCKED' USING ERRCODE = 'P0001'; END IF;
  IF OLD.status = 'VOID' THEN RAISE EXCEPTION 'WASTE_LOCKED' USING ERRCODE = 'P0001'; END IF;
  IF OLD.status = 'APPROVED' AND NOT EXISTS (SELECT 1 FROM ops.waste_corrections WHERE id = c AND waste_id = OLD.id AND status = 'APPROVED' AND xmin = pg_current_xact_id()::xid) THEN RAISE EXCEPTION 'CORRECTION_REQUIRED' USING ERRCODE = 'P0001'; END IF;
  IF OLD.status = 'APPROVED' AND NEW.status = 'RECORDED' THEN RAISE EXCEPTION 'INVALID_TRANSITION' USING ERRCODE = 'P0001'; END IF;
  RETURN NEW; END $$;
CREATE TRIGGER waste_guard BEFORE INSERT OR UPDATE ON ops.waste_records FOR EACH ROW EXECUTE FUNCTION ops.waste_guard();
CREATE FUNCTION ops.weighbridge_closed() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'WEIGHBRIDGE_DISABLED' USING ERRCODE = 'P0001'; END $$;
CREATE TRIGGER weighbridge_closed BEFORE INSERT OR UPDATE ON ops.weighbridge_records FOR EACH ROW EXECUTE FUNCTION ops.weighbridge_closed();
-- A tour is verified once a quantity is recorded; a cancelled record does not count. No ticket is needed.
CREATE OR REPLACE FUNCTION ops.tour_unloading_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'COMPLETED' AND OLD.status = 'IN_PROGRESS' AND NOT EXISTS (SELECT 1 FROM ops.interventions WHERE tour_id = NEW.id) THEN RAISE EXCEPTION 'TOUR_NO_OPERATION' USING ERRCODE = 'P0001'; END IF;
  IF NEW.status = 'VERIFIED' AND NOT EXISTS (SELECT 1 FROM ops.waste_records WHERE tour_id = NEW.id AND status <> 'VOID') THEN RAISE EXCEPTION 'TOUR_NO_UNLOADING' USING ERRCODE = 'P0001'; END IF;
  RETURN NEW;
END $$;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['waste_categories','unloading_centers','waste_corrections'] LOOP
    EXECUTE format('CREATE TRIGGER zz_audit AFTER INSERT OR UPDATE ON ops.%I FOR EACH ROW EXECUTE FUNCTION audit.capture()', t);
    EXECUTE format('CREATE TRIGGER zz_touch BEFORE UPDATE ON ops.%I FOR EACH ROW EXECUTE FUNCTION ops.touch()', t);
    EXECUTE format('CREATE TRIGGER no_delete BEFORE DELETE ON ops.%I FOR EACH ROW EXECUTE FUNCTION ops.no_delete()', t);
  END LOOP; END $$;
CREATE TRIGGER zz_touch BEFORE UPDATE ON ops.waste_records FOR EACH ROW EXECUTE FUNCTION ops.touch();

-- ───────────── roles and permissions (added; nothing the institution configured is removed) ─────────────
INSERT INTO auth.permissions (code) VALUES ('waste.approve'), ('waste.configure');
INSERT INTO auth.roles (code, name_ar, name_fr, name_en) VALUES
 ('WASTE_MANAGER', 'مسؤول تسيير النفايات', 'Responsable gestion des déchets', 'Waste management manager'), ('FLEET_MANAGER', 'مسؤول الحظيرة', 'Responsable du parc', 'Fleet manager'),
 ('LIGHTING_MANAGER', 'مسؤول الإنارة العمومية', 'Responsable éclairage public', 'Lighting maintenance manager'), ('DATA_ENTRY', 'مدخل البيانات', 'Agent de saisie', 'Data entry officer');
INSERT INTO auth.role_permissions (role_code, permission_code) SELECT r, unnest(p) FROM (VALUES
  ('SYSTEM_ADMIN', ARRAY['waste.approve','waste.configure']), ('GENERAL_MANAGER', ARRAY['waste.approve']), ('DEPARTMENT_MANAGER', ARRAY['waste.approve','waste.configure']),
  ('WASTE_MANAGER', ARRAY['ops.view','report.view','point.manage','container.manage','container.deploy','tour.manage','tour.operate','waste.record','waste.approve','waste.configure','field.verify','order.report']),
  ('FLEET_MANAGER', ARRAY['ops.view','report.view','fleet.manage','gps.manage','order.report','order.manage']), ('LIGHTING_MANAGER', ARRAY['ops.view','report.view','asset.manage','order.report','order.manage','order.verify']),
  ('DATA_ENTRY', ARRAY['ops.view','report.view','waste.record'])) x(r, p) ON CONFLICT DO NOTHING;

-- ───────────── read models ─────────────
CREATE VIEW api.waste AS SELECT w.id::text, w.at, api.meta(w.created_at, w.updated_at, w.xmin) || jsonb_build_object('id', w.id, 'ref', w.ref, 'tourId', w.tour_id, 'kind', w.kind, 'quantity', coalesce(w.quantity, b.net_t), 'unit', w.unit, 'quantityKg', coalesce(w.quantity_kg, b.net_t * 1000), 'categoryId', w.category_id, 'centerId', w.center_id, 'destination', w.destination, 'at', w.at,
  'vehicleId', w.vehicle_id, 'driverId', w.driver_id, 'communeId', w.commune_id, 'sectorId', w.sector_id, 'notes', w.notes, 'photoId', w.file_id, 'status', w.status, 'approvedBy', api.uname(w.approved_by), 'approvedAt', w.approved_at, 'voidReason', w.void_reason,
  'grossT', b.gross_t, 'tareT', b.tare_t, 'weighbridgeRef', coalesce(b.ticket_ref, ''), 'createdBy', api.uname(w.created_by)) AS doc FROM ops.waste_records w LEFT JOIN ops.weighbridge_records b ON b.id = w.weighbridge_id;
CREATE VIEW api."wasteCorrections" AS SELECT c.id::text, c.created_at AS at, api.meta(c.created_at, c.updated_at, c.xmin) || jsonb_build_object('id', c.id, 'ref', c.ref, 'wasteId', c.waste_id, 'kind', c.kind, 'before', c.before, 'after', c.after, 'reason', c.reason, 'status', c.status, 'requestedBy', api.uname(c.requested_by), 'decidedBy', api.uname(c.decided_by), 'decidedAt', c.decided_at, 'decisionNote', c.decision_note) AS doc FROM ops.waste_corrections c;
CREATE VIEW api."wasteCategories" AS SELECT c.id::text, c.created_at AS at, api.meta(c.created_at, c.updated_at, c.xmin) || jsonb_build_object('id', c.id, 'code', c.code, 'nameAr', c.name_ar, 'nameFr', c.name_fr, 'nameEn', c.name_en, 'status', c.status, 'official', c.official, 'position', c.position) AS doc FROM ops.waste_categories c;
CREATE VIEW api.centers AS SELECT c.id::text, c.created_at AS at, api.meta(c.created_at, c.updated_at, c.xmin) || api.loc(c.geom, c.location_source) || jsonb_build_object('id', c.id, 'code', c.code, 'nameAr', c.name_ar, 'nameFr', c.name_fr, 'communeId', c.commune_id, 'status', c.status, 'notes', c.notes) AS doc FROM ops.unloading_centers c;

GRANT SELECT ON api.waste, api."wasteCorrections", api."wasteCategories", api.centers TO oures_api;
GRANT SELECT, INSERT, UPDATE ON ops.waste_categories, ops.unloading_centers, ops.waste_corrections TO oures_api;
REVOKE INSERT, UPDATE ON ops.weighbridge_records FROM oures_api;
