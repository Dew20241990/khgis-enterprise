-- OUReS GeoManager: central institutional database. PostgreSQL 16 + PostGIS 3.
-- Coordinate reference system: WGS 84 (EPSG:4326), longitude first. Areas and distances are computed on the ellipsoid (geography).
-- Applied once, inside one transaction, by the migration runner. Never edit after release: add 0002_*.sql instead.

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE SCHEMA auth; CREATE SCHEMA geo; CREATE SCHEMA ops; CREATE SCHEMA audit;

-- ───────────── identity ─────────────
CREATE TABLE auth.roles (code text PRIMARY KEY CHECK (code ~ '^[A-Z_]+$'), name_ar text NOT NULL, name_fr text NOT NULL, name_en text NOT NULL, is_system boolean NOT NULL DEFAULT true);
CREATE TABLE auth.permissions (code text PRIMARY KEY CHECK (code ~ '^[a-z]+\.[a-z]+$'));
-- Deny by default: a permission exists for a role only if a row says so.
CREATE TABLE auth.role_permissions (role_code text NOT NULL REFERENCES auth.roles ON DELETE CASCADE, permission_code text NOT NULL REFERENCES auth.permissions ON DELETE CASCADE, PRIMARY KEY (role_code, permission_code));
CREATE TABLE auth.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username text NOT NULL CHECK (username ~ '^[a-z0-9._-]{3,40}$'),
  display_name text NOT NULL, password_hash text NOT NULL, security_stamp uuid NOT NULL DEFAULT gen_random_uuid(),
  is_active boolean NOT NULL DEFAULT true, must_change_password boolean NOT NULL DEFAULT true,
  failed_logins int NOT NULL DEFAULT 0 CHECK (failed_logins >= 0), locked_until timestamptz, last_login_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX users_username_uq ON auth.users (lower(username));
CREATE TABLE auth.user_roles (user_id uuid NOT NULL REFERENCES auth.users ON DELETE CASCADE, role_code text NOT NULL REFERENCES auth.roles, PRIMARY KEY (user_id, role_code));
-- Only the SHA-256 of a refresh token is stored. Reuse of a rotated token revokes its whole family.
CREATE TABLE auth.refresh_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES auth.users ON DELETE CASCADE, family_id uuid NOT NULL,
  token_sha256 bytea NOT NULL UNIQUE CHECK (length(token_sha256) = 32), created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL,
  rotated_at timestamptz, revoked_at timestamptz, user_agent text, ip inet, CHECK (expires_at > created_at));
CREATE INDEX refresh_tokens_family_ix ON auth.refresh_tokens (family_id);
CREATE INDEX refresh_tokens_user_ix ON auth.refresh_tokens (user_id) WHERE revoked_at IS NULL;

-- ───────────── administrative geography (separate from operational sectors) ─────────────
CREATE TABLE geo.dairas (id text PRIMARY KEY, wilaya_code text NOT NULL DEFAULT '40', name_ar text NOT NULL, name_fr text NOT NULL);
CREATE TABLE geo.communes (
  id text PRIMARY KEY, daira_id text NOT NULL REFERENCES geo.dairas, name_ar text NOT NULL, name_fr text NOT NULL,
  -- Stays PENDING until the institution confirms the membership against Décret exécutif 91-306.
  membership_status text NOT NULL DEFAULT 'PENDING' CHECK (membership_status IN ('PENDING','CONFIRMED')), membership_source text NOT NULL);
CREATE INDEX communes_daira_ix ON geo.communes (daira_id);
CREATE TABLE geo.commune_boundaries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), commune_id text NOT NULL REFERENCES geo.communes,
  geom geometry(MultiPolygon,4326) NOT NULL CHECK (ST_IsValid(geom) AND NOT ST_IsEmpty(geom)),
  area_m2 double precision GENERATED ALWAYS AS (ST_Area(geom::geography)) STORED,
  source text NOT NULL CHECK (btrim(source) <> ''), file_name text NOT NULL, status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','VERIFIED','REPLACED')),
  imported_at timestamptz NOT NULL DEFAULT now(), imported_by uuid NOT NULL REFERENCES auth.users);
CREATE UNIQUE INDEX commune_boundaries_current_uq ON geo.commune_boundaries (commune_id) WHERE status <> 'REPLACED';
CREATE INDEX commune_boundaries_geom_ix ON geo.commune_boundaries USING gist (geom);

-- ───────────── people ─────────────
CREATE TABLE ops.employees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, user_id uuid UNIQUE REFERENCES auth.users, name_ar text NOT NULL CHECK (btrim(name_ar) <> ''), name_fr text NOT NULL DEFAULT '',
  function text NOT NULL CHECK (function IN ('driver','collector','sweeper','electrician','gardener','leader','supervisor','mechanic','other')),
  phone text NOT NULL DEFAULT '', status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE ops.teams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, name_ar text NOT NULL, name_fr text NOT NULL DEFAULT '',
  activity text NOT NULL CHECK (activity IN ('cleanliness','lighting','green')), leader_id uuid NOT NULL, status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE (id, activity));
CREATE TABLE ops.team_members (team_id uuid NOT NULL REFERENCES ops.teams, employee_id uuid NOT NULL REFERENCES ops.employees, joined_on date NOT NULL DEFAULT current_date, PRIMARY KEY (team_id, employee_id));
CREATE INDEX team_members_employee_ix ON ops.team_members (employee_id);
-- The leader must be a member; checked at commit so team and members can be inserted together.
ALTER TABLE ops.teams ADD CONSTRAINT teams_leader_is_member FOREIGN KEY (id, leader_id) REFERENCES ops.team_members (team_id, employee_id) DEFERRABLE INITIALLY DEFERRED;

-- ───────────── operational sectors ─────────────
CREATE TABLE ops.sectors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, name_ar text NOT NULL CHECK (btrim(name_ar) <> ''), name_fr text NOT NULL DEFAULT '',
  commune_id text NOT NULL REFERENCES geo.communes, geom geometry(MultiPolygon,4326) NOT NULL CHECK (ST_IsValid(geom) AND NOT ST_IsEmpty(geom)),
  area_m2 double precision GENERATED ALWAYS AS (ST_Area(geom::geography)) STORED, geometry_version int NOT NULL DEFAULT 1 CHECK (geometry_version >= 1),
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE','SUPERSEDED')), manager_id uuid REFERENCES ops.employees, source text NOT NULL,
  overlap_accepted boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX sectors_geom_ix ON ops.sectors USING gist (geom);
CREATE INDEX sectors_commune_ix ON ops.sectors (commune_id);
CREATE TABLE ops.sector_parents (sector_id uuid NOT NULL REFERENCES ops.sectors, parent_id uuid NOT NULL REFERENCES ops.sectors, PRIMARY KEY (sector_id, parent_id), CHECK (sector_id <> parent_id));
CREATE TABLE ops.sector_versions (
  sector_id uuid NOT NULL REFERENCES ops.sectors, version int NOT NULL, geom geometry(MultiPolygon,4326) NOT NULL, valid_to timestamptz NOT NULL DEFAULT now(),
  reason text NOT NULL CHECK (btrim(reason) <> ''), changed_by uuid REFERENCES auth.users, PRIMARY KEY (sector_id, version));

CREATE FUNCTION ops.sector_at(p geometry) RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT id FROM ops.sectors WHERE status = 'ACTIVE' AND ST_Covers(geom, p) ORDER BY code LIMIT 1 $$;
CREATE FUNCTION ops.sector_overlaps(g geometry, ignore uuid DEFAULT NULL) RETURNS TABLE (sector_id uuid, code text, area_m2 double precision) LANGUAGE sql STABLE AS $$
  SELECT s.id, s.code, a.m2 FROM ops.sectors s CROSS JOIN LATERAL (SELECT ST_Area(ST_Intersection(s.geom, g)::geography) AS m2) a
  WHERE s.status = 'ACTIVE' AND s.id IS DISTINCT FROM ignore AND s.geom && g AND ST_Intersects(s.geom, g) AND a.m2 > 5 $$;
CREATE FUNCTION ops.uncovered_area(commune text) RETURNS geometry LANGUAGE sql STABLE AS $$
  SELECT ST_Difference(b.geom, coalesce((SELECT ST_Union(s.geom) FROM ops.sectors s WHERE s.status = 'ACTIVE' AND s.geom && b.geom), ST_GeomFromText('POLYGON EMPTY', 4326)))
  FROM geo.commune_boundaries b WHERE b.commune_id = commune AND b.status <> 'REPLACED' $$;

CREATE FUNCTION ops.sector_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE found text;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.status = 'SUPERSEDED' THEN RAISE EXCEPTION 'SECTOR_NOT_ACTIVE' USING ERRCODE = 'P0001'; END IF;
  IF NEW.status = 'ACTIVE' AND NOT NEW.overlap_accepted AND (TG_OP = 'INSERT' OR NOT ST_Equals(OLD.geom, NEW.geom) OR OLD.status <> 'ACTIVE') THEN
    PERFORM pg_advisory_xact_lock(hashtext('ops.sectors.geom')); -- two simultaneous drawings cannot both miss each other
    SELECT string_agg(code, ', ') INTO found FROM ops.sector_overlaps(NEW.geom, NEW.id);
    IF found IS NOT NULL THEN RAISE EXCEPTION 'GEOM_OVERLAP: %', found USING ERRCODE = 'P0001'; END IF;
  END IF;
  IF TG_OP = 'UPDATE' AND NOT ST_OrderingEquals(OLD.geom, NEW.geom) THEN
    IF NEW.geometry_version <> OLD.geometry_version + 1 THEN RAISE EXCEPTION 'STALE_GEOMETRY' USING ERRCODE = 'P0001'; END IF;
    INSERT INTO ops.sector_versions (sector_id, version, geom, reason, changed_by)
    VALUES (OLD.id, OLD.geometry_version, OLD.geom, coalesce(nullif(current_setting('ops.reason', true), ''), ''), nullif(current_setting('ops.user_id', true), '')::uuid);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sector_guard BEFORE INSERT OR UPDATE ON ops.sectors FOR EACH ROW EXECUTE FUNCTION ops.sector_guard();

-- ───────────── fleet ─────────────
CREATE TABLE ops.vehicles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, registration text NOT NULL, type text NOT NULL CHECK (type IN ('compactor','tipper','tractor','sweeper','tanker','bucket_truck','pickup','other')),
  capacity_t numeric(6,2) CHECK (capacity_t >= 0), status text NOT NULL DEFAULT 'OPERATIONAL' CHECK (status IN ('OPERATIONAL','MAINTENANCE','OUT_OF_SERVICE')),
  driver_id uuid REFERENCES ops.employees, team_id uuid REFERENCES ops.teams,
  gps_status text NOT NULL DEFAULT 'NOT_INSTALLED' CHECK (gps_status IN ('NOT_INSTALLED','DEVICE_INSTALLED','PENDING_CONNECTION','CONNECTED','DISCONNECTED','UNDER_MAINTENANCE')),
  notes text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX vehicles_registration_uq ON ops.vehicles (replace(upper(registration), ' ', ''));
CREATE TABLE ops.gps_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, serial text NOT NULL UNIQUE, vehicle_id uuid UNIQUE REFERENCES ops.vehicles, installed_on date,
  last_communication_at timestamptz, data_source text NOT NULL DEFAULT '', verification text NOT NULL DEFAULT 'UNVERIFIED' CHECK (verification IN ('UNVERIFIED','VERIFIED')),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((vehicle_id IS NULL) = (installed_on IS NULL)), CHECK (verification = 'UNVERIFIED' OR last_communication_at IS NOT NULL));
CREATE FUNCTION ops.gps_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.gps_status <> 'NOT_INSTALLED' AND NOT EXISTS (SELECT 1 FROM ops.gps_devices d WHERE d.vehicle_id = NEW.id) THEN RAISE EXCEPTION 'GPS_DEVICE_REQUIRED' USING ERRCODE = 'P0001'; END IF;
  IF NEW.gps_status = 'CONNECTED' AND NOT EXISTS (SELECT 1 FROM ops.gps_devices d WHERE d.vehicle_id = NEW.id AND d.verification = 'VERIFIED') THEN RAISE EXCEPTION 'GPS_NO_TELEMETRY' USING ERRCODE = 'P0001'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER gps_guard BEFORE INSERT OR UPDATE OF gps_status ON ops.vehicles FOR EACH ROW EXECUTE FUNCTION ops.gps_guard();
-- Three separate sources, never merged: MANUAL (typed), MOBILE_GPS (phone), GPS_DEVICE (vehicle device, verified telemetry only).
CREATE TABLE ops.vehicle_positions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, vehicle_id uuid NOT NULL REFERENCES ops.vehicles, geom geometry(Point,4326) NOT NULL,
  source text NOT NULL CHECK (source IN ('GPS_DEVICE','MOBILE_GPS','MANUAL')), device_id uuid REFERENCES ops.gps_devices, accuracy_m real, recorded_at timestamptz NOT NULL, received_at timestamptz NOT NULL DEFAULT now(),
  recorded_by uuid REFERENCES auth.users, note text NOT NULL DEFAULT '', CHECK ((source = 'GPS_DEVICE') = (device_id IS NOT NULL)), CHECK (source = 'GPS_DEVICE' OR recorded_by IS NOT NULL));
CREATE INDEX vehicle_positions_vehicle_ix ON ops.vehicle_positions (vehicle_id, recorded_at DESC);
CREATE TABLE ops.fuel_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), vehicle_id uuid NOT NULL REFERENCES ops.vehicles, day date NOT NULL, liters numeric(8,2) NOT NULL CHECK (liters > 0 AND liters <= 2000),
  cost_da numeric(12,2) CHECK (cost_da >= 0), odometer_km int CHECK (odometer_km >= 0), receipt_ref text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(), created_by uuid NOT NULL REFERENCES auth.users);
CREATE INDEX fuel_vehicle_ix ON ops.fuel_records (vehicle_id, day);
CREATE TABLE ops.equipment (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, name_ar text NOT NULL, name_fr text NOT NULL DEFAULT '', category text NOT NULL, quantity int NOT NULL CHECK (quantity >= 0),
  team_id uuid REFERENCES ops.teams, status text NOT NULL DEFAULT 'AVAILABLE' CHECK (status IN ('AVAILABLE','MAINTENANCE','OUT_OF_SERVICE')), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());

-- ───────────── sector assignments ─────────────
CREATE TABLE ops.sector_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), sector_id uuid NOT NULL REFERENCES ops.sectors, team_id uuid NOT NULL, activity text NOT NULL,
  leader_id uuid NOT NULL REFERENCES ops.employees, vehicle_id uuid REFERENCES ops.vehicles, start_date date NOT NULL, end_date date, work_days int[] NOT NULL CHECK (cardinality(work_days) BETWEEN 1 AND 7 AND work_days <@ ARRAY[0,1,2,3,4,5,6]),
  starts_at time NOT NULL, ends_at time NOT NULL, kind text NOT NULL DEFAULT 'PERMANENT' CHECK (kind IN ('PERMANENT','TEMPORARY')), replaces_id uuid REFERENCES ops.sector_assignments,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','ENDED','CANCELLED')), notes text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), created_by uuid REFERENCES auth.users,
  FOREIGN KEY (team_id, activity) REFERENCES ops.teams (id, activity), -- a team can only take its own activity
  CHECK (end_date IS NULL OR end_date >= start_date), CHECK (starts_at <> ends_at), CHECK (kind = 'PERMANENT' OR end_date IS NOT NULL),
  -- One permanent (and one temporary) team per sector and activity on any day.
  CONSTRAINT assignment_conflict EXCLUDE USING gist (sector_id WITH =, activity WITH =, kind WITH =, daterange(start_date, end_date, '[]') WITH &&) WHERE (status <> 'CANCELLED'));
CREATE TABLE ops.assignment_employees (assignment_id uuid NOT NULL REFERENCES ops.sector_assignments, employee_id uuid NOT NULL REFERENCES ops.employees, PRIMARY KEY (assignment_id, employee_id));
CREATE TABLE ops.assignment_equipment (assignment_id uuid NOT NULL REFERENCES ops.sector_assignments, equipment_id uuid NOT NULL REFERENCES ops.equipment, PRIMARY KEY (assignment_id, equipment_id));

-- ───────────── files: bytes on disk, facts here ─────────────
CREATE TABLE ops.files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), storage_key text NOT NULL UNIQUE CHECK (storage_key ~ '^[0-9a-f]{2}/[0-9a-f]{32}\.(jpg|png|webp|pdf)$'), original_name text NOT NULL DEFAULT '',
  media_type text NOT NULL CHECK (media_type IN ('image/jpeg','image/png','image/webp','application/pdf')), bytes int NOT NULL CHECK (bytes > 0 AND bytes <= 20971520), sha256 bytea NOT NULL CHECK (length(sha256) = 32),
  category text NOT NULL CHECK (category IN ('BEFORE','AFTER','ASSET','MAINTENANCE','DOCUMENT')), captured_at timestamptz, uploaded_at timestamptz NOT NULL DEFAULT now(), uploaded_by uuid NOT NULL REFERENCES auth.users);
CREATE INDEX files_sha_ix ON ops.files (sha256);

-- ───────────── assets ─────────────
CREATE TABLE ops.collection_points (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, type text NOT NULL CHECK (type IN ('public_point','street_accumulation','container_point','illegal_dump','black_spot','emergency')), name_ar text NOT NULL, name_fr text NOT NULL DEFAULT '',
  commune_id text NOT NULL REFERENCES geo.communes, sector_id uuid REFERENCES ops.sectors, geom geometry(Point,4326), location_source text NOT NULL DEFAULT 'UNKNOWN' CHECK (location_source IN ('GPS_DEVICE','MOBILE_GPS','MANUAL','UNKNOWN')),
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')), spot_state text CHECK (spot_state IN ('OPEN','RESOLVED')), resolved_at timestamptz, notes text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((geom IS NULL) = (location_source = 'UNKNOWN')), CHECK ((spot_state IS NOT NULL) = (type IN ('illegal_dump','black_spot'))));
CREATE INDEX points_geom_ix ON ops.collection_points USING gist (geom); CREATE INDEX points_sector_ix ON ops.collection_points (sector_id);
CREATE SEQUENCE ops.container_code_seq; -- numbers of retired containers are never handed out again
CREATE TABLE ops.containers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE DEFAULT 'OU-NAD-KH-' || lpad(nextval('ops.container_code_seq')::text, 6, '0') CHECK (code ~ '^OU-NAD-KH-\d{6,}$'),
  type text NOT NULL, capacity_l int NOT NULL CHECK (capacity_l > 0 AND capacity_l <= 40000), material text NOT NULL, commune_id text NOT NULL REFERENCES geo.communes, sector_id uuid REFERENCES ops.sectors, team_id uuid REFERENCES ops.teams, neighborhood text NOT NULL DEFAULT '',
  geom geometry(Point,4326), location_source text NOT NULL DEFAULT 'UNKNOWN' CHECK (location_source IN ('GPS_DEVICE','MOBILE_GPS','MANUAL','UNKNOWN')), distributed_on date, distributed_to text NOT NULL DEFAULT '', installed_on date, collection_days int[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'REGISTERED' CHECK (status IN ('REGISTERED','QR_GENERATED','READY_FOR_DISTRIBUTION','DISTRIBUTED','INSTALLED','ACTIVE','MAINTENANCE','DAMAGED','MISSING','REPLACED','RETIRED')),
  replaced_by_id uuid REFERENCES ops.containers, notes text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((geom IS NULL) = (location_source = 'UNKNOWN')), CONSTRAINT container_in_service_is_proven CHECK (status NOT IN ('INSTALLED','ACTIVE') OR (geom IS NOT NULL AND installed_on IS NOT NULL AND distributed_on IS NOT NULL)),
  CONSTRAINT container_distribution_is_dated CHECK (status <> 'DISTRIBUTED' OR distributed_on IS NOT NULL), CHECK ((status = 'REPLACED') = (replaced_by_id IS NOT NULL)));
CREATE INDEX containers_geom_ix ON ops.containers USING gist (geom); CREATE INDEX containers_sector_ix ON ops.containers (sector_id); CREATE INDEX containers_status_ix ON ops.containers (status);
CREATE TABLE ops.container_transitions (from_status text NOT NULL, to_status text NOT NULL, PRIMARY KEY (from_status, to_status));
INSERT INTO ops.container_transitions VALUES
 ('REGISTERED','QR_GENERATED'),('REGISTERED','RETIRED'),('QR_GENERATED','READY_FOR_DISTRIBUTION'),('QR_GENERATED','RETIRED'),('READY_FOR_DISTRIBUTION','DISTRIBUTED'),('READY_FOR_DISTRIBUTION','RETIRED'),
 ('DISTRIBUTED','INSTALLED'),('DISTRIBUTED','READY_FOR_DISTRIBUTION'),('DISTRIBUTED','MISSING'),('DISTRIBUTED','DAMAGED'),('INSTALLED','ACTIVE'),('INSTALLED','MAINTENANCE'),('INSTALLED','DAMAGED'),('INSTALLED','MISSING'),('INSTALLED','RETIRED'),
 ('ACTIVE','MAINTENANCE'),('ACTIVE','DAMAGED'),('ACTIVE','MISSING'),('ACTIVE','RETIRED'),('MAINTENANCE','ACTIVE'),('MAINTENANCE','DAMAGED'),('MAINTENANCE','RETIRED'),('DAMAGED','MAINTENANCE'),('DAMAGED','REPLACED'),('DAMAGED','RETIRED'),('MISSING','ACTIVE'),('MISSING','REPLACED'),('MISSING','RETIRED');
CREATE TABLE ops.lighting_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, pole_ref text NOT NULL DEFAULT '', lamp_ref text NOT NULL DEFAULT '', pole_type text NOT NULL, lamp_tech text NOT NULL, power_w int CHECK (power_w BETWEEN 0 AND 5000),
  condition text NOT NULL DEFAULT 'UNVERIFIED' CHECK (condition IN ('UNVERIFIED','OPERATIONAL','FAULTY','OUT_OF_SERVICE')), condition_verified_at timestamptz, commune_id text NOT NULL REFERENCES geo.communes, sector_id uuid REFERENCES ops.sectors, team_id uuid REFERENCES ops.teams,
  geom geometry(Point,4326), location_source text NOT NULL DEFAULT 'UNKNOWN' CHECK (location_source IN ('GPS_DEVICE','MOBILE_GPS','MANUAL','UNKNOWN')), installed_on date, notes text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((geom IS NULL) = (location_source = 'UNKNOWN')), CHECK (condition = 'UNVERIFIED' OR condition_verified_at IS NOT NULL));
CREATE INDEX lighting_geom_ix ON ops.lighting_assets USING gist (geom); CREATE INDEX lighting_sector_ix ON ops.lighting_assets (sector_id);
CREATE TABLE ops.green_spaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, name_ar text NOT NULL, name_fr text NOT NULL DEFAULT '', type text NOT NULL, commune_id text NOT NULL REFERENCES geo.communes, sector_id uuid REFERENCES ops.sectors, team_id uuid REFERENCES ops.teams,
  geom geometry(MultiPolygon,4326) CHECK (geom IS NULL OR ST_IsValid(geom)), area_m2 double precision GENERATED ALWAYS AS (ST_Area(geom::geography)) STORED, vegetation text NOT NULL DEFAULT '',
  condition text NOT NULL DEFAULT 'UNVERIFIED' CHECK (condition IN ('UNVERIFIED','GOOD','FAIR','POOR')), irrigation text NOT NULL DEFAULT 'none', notes text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX green_geom_ix ON ops.green_spaces USING gist (geom);
CREATE TABLE ops.qr_codes (
  code text PRIMARY KEY, container_id uuid UNIQUE REFERENCES ops.containers, lighting_id uuid UNIQUE REFERENCES ops.lighting_assets, green_id uuid UNIQUE REFERENCES ops.green_spaces,
  print_count int NOT NULL DEFAULT 0, last_printed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), created_by uuid NOT NULL REFERENCES auth.users, CHECK (num_nonnulls(container_id, lighting_id, green_id) = 1));

-- ───────────── collection tours ─────────────
CREATE TABLE ops.collection_tours (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), ref text NOT NULL UNIQUE, day date NOT NULL, sector_id uuid NOT NULL REFERENCES ops.sectors, sector_code text NOT NULL, sector_version int NOT NULL,
  vehicle_id uuid REFERENCES ops.vehicles, driver_id uuid REFERENCES ops.employees, team_id uuid REFERENCES ops.teams, leader_id uuid REFERENCES ops.employees, route geometry(LineString,4326), planned_departure time NOT NULL, actual_departure timestamptz, actual_return timestamptz,
  status text NOT NULL DEFAULT 'PLANNED' CHECK (status IN ('PLANNED','ASSIGNED','IN_PROGRESS','COMPLETED','VERIFIED','CLOSED','CANCELLED')), destination text NOT NULL DEFAULT '', waste_type text NOT NULL DEFAULT 'household',
  completed_by uuid REFERENCES auth.users, verified_by uuid REFERENCES auth.users, verified_at timestamptz, closed_by uuid REFERENCES auth.users, closed_at timestamptz, cancel_reason text NOT NULL DEFAULT '', return_reason text NOT NULL DEFAULT '', notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), created_by uuid REFERENCES auth.users,
  CONSTRAINT tour_crew_complete CHECK (status IN ('PLANNED','CANCELLED') OR num_nulls(vehicle_id, driver_id, team_id, leader_id) = 0), CHECK (actual_return IS NULL OR actual_return >= actual_departure),
  CONSTRAINT tour_no_self_approval CHECK (verified_by IS NULL OR verified_by <> completed_by), CHECK (status NOT IN ('VERIFIED','CLOSED') OR verified_by IS NOT NULL), CHECK (status <> 'CANCELLED' OR btrim(cancel_reason) <> ''));
CREATE UNIQUE INDEX tour_vehicle_busy ON ops.collection_tours (vehicle_id) WHERE status = 'IN_PROGRESS';
CREATE UNIQUE INDEX tour_driver_busy ON ops.collection_tours (driver_id) WHERE status = 'IN_PROGRESS';
CREATE INDEX tours_day_ix ON ops.collection_tours (day, status); CREATE INDEX tours_sector_ix ON ops.collection_tours (sector_id);
CREATE TABLE ops.tour_members (tour_id uuid NOT NULL REFERENCES ops.collection_tours, employee_id uuid NOT NULL REFERENCES ops.employees, PRIMARY KEY (tour_id, employee_id));
CREATE TABLE ops.tour_points (tour_id uuid NOT NULL REFERENCES ops.collection_tours, point_id uuid NOT NULL REFERENCES ops.collection_points, position int NOT NULL, PRIMARY KEY (tour_id, point_id));
CREATE TABLE ops.tour_exceptions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tour_id uuid NOT NULL REFERENCES ops.collection_tours, type text NOT NULL, note text NOT NULL CHECK (btrim(note) <> ''), from_vehicle_id uuid REFERENCES ops.vehicles, to_vehicle_id uuid REFERENCES ops.vehicles, at timestamptz NOT NULL DEFAULT now(), by_user uuid NOT NULL REFERENCES auth.users);
CREATE TABLE ops.tour_transitions (from_status text NOT NULL, to_status text NOT NULL, PRIMARY KEY (from_status, to_status));
INSERT INTO ops.tour_transitions VALUES ('PLANNED','ASSIGNED'),('PLANNED','CANCELLED'),('ASSIGNED','IN_PROGRESS'),('ASSIGNED','CANCELLED'),('IN_PROGRESS','COMPLETED'),('IN_PROGRESS','CANCELLED'),('COMPLETED','VERIFIED'),('COMPLETED','IN_PROGRESS'),('VERIFIED','CLOSED');
CREATE TABLE ops.weighbridge_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), ticket_ref text NOT NULL CHECK (btrim(ticket_ref) <> ''), destination text NOT NULL, gross_t numeric(7,3) NOT NULL, tare_t numeric(7,3) NOT NULL CHECK (tare_t > 0), net_t numeric(7,3) GENERATED ALWAYS AS (gross_t - tare_t) STORED,
  weighed_at timestamptz NOT NULL, created_by uuid NOT NULL REFERENCES auth.users, CHECK (gross_t > tare_t));
CREATE UNIQUE INDEX weighbridge_ticket_uq ON ops.weighbridge_records (destination, lower(ticket_ref));
CREATE TABLE ops.waste_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tour_id uuid NOT NULL REFERENCES ops.collection_tours, kind text NOT NULL CHECK (kind IN ('ESTIMATED','MEASURED','WEIGHBRIDGE')), quantity numeric(7,3) CHECK (quantity > 0 AND quantity <= 100), unit text NOT NULL DEFAULT 't' CHECK (unit IN ('t','m3')),
  weighbridge_id uuid UNIQUE REFERENCES ops.weighbridge_records, destination text NOT NULL CHECK (btrim(destination) <> ''), at timestamptz NOT NULL DEFAULT now(), file_id uuid REFERENCES ops.files, created_by uuid NOT NULL REFERENCES auth.users,
  -- A confirmed quantity exists only through its ticket, never typed.
  CONSTRAINT waste_kind_is_honest CHECK ((kind = 'WEIGHBRIDGE') = (weighbridge_id IS NOT NULL) AND (kind = 'WEIGHBRIDGE') = (quantity IS NULL)));
CREATE INDEX waste_tour_ix ON ops.waste_records (tour_id);

-- ───────────── work orders and interventions ─────────────
CREATE TABLE ops.work_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), ref text NOT NULL UNIQUE, activity text NOT NULL CHECK (activity IN ('cleanliness','lighting','green','fleet')), origin text NOT NULL CHECK (origin IN ('report','inspection','plan')), op_type text NOT NULL, title text NOT NULL CHECK (btrim(title) <> ''), description text NOT NULL DEFAULT '',
  point_id uuid REFERENCES ops.collection_points, container_id uuid REFERENCES ops.containers, lighting_id uuid REFERENCES ops.lighting_assets, green_id uuid REFERENCES ops.green_spaces, vehicle_id uuid REFERENCES ops.vehicles, equipment_id uuid REFERENCES ops.equipment, target_sector_id uuid REFERENCES ops.sectors,
  target_id uuid GENERATED ALWAYS AS (coalesce(point_id, container_id, lighting_id, green_id, vehicle_id, equipment_id, target_sector_id)) STORED,
  sector_id uuid REFERENCES ops.sectors, sector_code text NOT NULL DEFAULT '', sector_version int, priority text NOT NULL CHECK (priority IN ('critical','high','medium','low')),
  status text NOT NULL DEFAULT 'REPORTED' CHECK (status IN ('REPORTED','VALIDATED','ORDERED','ASSIGNED','IN_PROGRESS','SUBMITTED','VERIFIED','CLOSED','REJECTED','CANCELLED')), due_date date, team_id uuid REFERENCES ops.teams, employee_id uuid REFERENCES ops.employees,
  started_at timestamptz, submitted_at timestamptz, submitted_by uuid REFERENCES auth.users, verified_at timestamptz, verified_by uuid REFERENCES auth.users, closed_at timestamptz, closed_by uuid REFERENCES auth.users, reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), created_by uuid REFERENCES auth.users,
  CHECK (num_nonnulls(point_id, container_id, lighting_id, green_id, vehicle_id, equipment_id, target_sector_id) = 1), CONSTRAINT order_no_self_approval CHECK (verified_by IS NULL OR verified_by <> submitted_by),
  CHECK (status NOT IN ('ASSIGNED','IN_PROGRESS','SUBMITTED','VERIFIED','CLOSED') OR (team_id IS NOT NULL AND employee_id IS NOT NULL)));
CREATE UNIQUE INDEX order_duplicate_open ON ops.work_orders (target_id, op_type) WHERE status NOT IN ('VERIFIED','CLOSED','REJECTED','CANCELLED');
CREATE INDEX orders_status_ix ON ops.work_orders (status, due_date); CREATE INDEX orders_team_ix ON ops.work_orders (team_id, status);
CREATE TABLE ops.order_transitions (from_status text NOT NULL, to_status text NOT NULL, PRIMARY KEY (from_status, to_status));
INSERT INTO ops.order_transitions VALUES ('REPORTED','VALIDATED'),('REPORTED','REJECTED'),('VALIDATED','ORDERED'),('VALIDATED','CANCELLED'),('ORDERED','ASSIGNED'),('ORDERED','CANCELLED'),('ASSIGNED','IN_PROGRESS'),('ASSIGNED','CANCELLED'),('IN_PROGRESS','SUBMITTED'),('IN_PROGRESS','CANCELLED'),('SUBMITTED','VERIFIED'),('SUBMITTED','IN_PROGRESS'),('VERIFIED','CLOSED');
CREATE TABLE ops.maintenance_records (work_order_id uuid PRIMARY KEY REFERENCES ops.work_orders, parts_used text NOT NULL DEFAULT '', cost_da numeric(12,2) CHECK (cost_da >= 0), recorded_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE ops.maintenance_plans (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, activity text NOT NULL, op_type text NOT NULL, target_type text NOT NULL, target_id uuid NOT NULL, every_days int NOT NULL CHECK (every_days BETWEEN 1 AND 730), next_date date NOT NULL, priority text NOT NULL, status text NOT NULL DEFAULT 'ACTIVE', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE ops.interventions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), ref text NOT NULL UNIQUE, client_key uuid NOT NULL UNIQUE, -- idempotency key created on the phone
  activity text NOT NULL CHECK (activity IN ('cleanliness','lighting','green','fleet')), op_type text NOT NULL, outcome text NOT NULL DEFAULT 'DONE' CHECK (outcome IN ('DONE','PARTIAL','NOT_DONE','INACCESSIBLE')),
  point_id uuid REFERENCES ops.collection_points, container_id uuid REFERENCES ops.containers, lighting_id uuid REFERENCES ops.lighting_assets, green_id uuid REFERENCES ops.green_spaces, vehicle_id uuid REFERENCES ops.vehicles, equipment_id uuid REFERENCES ops.equipment,
  target_id uuid GENERATED ALWAYS AS (coalesce(point_id, container_id, lighting_id, green_id, vehicle_id, equipment_id)) STORED,
  tour_id uuid REFERENCES ops.collection_tours, work_order_id uuid REFERENCES ops.work_orders, sector_id uuid REFERENCES ops.sectors, sector_code text NOT NULL DEFAULT '', sector_version int, team_id uuid REFERENCES ops.teams, employee_id uuid REFERENCES ops.employees, outside_assignment boolean NOT NULL DEFAULT false,
  performed_at timestamptz NOT NULL, submitted_at timestamptz NOT NULL DEFAULT now(), submitted_by uuid NOT NULL REFERENCES auth.users, status text NOT NULL DEFAULT 'SUBMITTED' CHECK (status IN ('SUBMITTED','VERIFIED','REJECTED')), verified_by uuid REFERENCES auth.users, verified_at timestamptz, reject_reason text NOT NULL DEFAULT '',
  geom geometry(Point,4326), location_source text NOT NULL DEFAULT 'UNKNOWN' CHECK (location_source IN ('GPS_DEVICE','MOBILE_GPS','MANUAL','UNKNOWN')), accuracy_m real CHECK (accuracy_m >= 0), qr_scanned boolean NOT NULL DEFAULT false, notes text NOT NULL DEFAULT '',
  CHECK (num_nonnulls(point_id, container_id, lighting_id, green_id, vehicle_id, equipment_id) <= 1), CHECK (tour_id IS NULL OR work_order_id IS NULL), CHECK ((geom IS NULL) = (location_source = 'UNKNOWN')),
  CONSTRAINT intervention_no_self_approval CHECK (verified_by IS NULL OR verified_by <> submitted_by), CHECK ((status = 'SUBMITTED') = (verified_by IS NULL)), CHECK (status <> 'REJECTED' OR btrim(reject_reason) <> ''));
CREATE UNIQUE INDEX tour_target_once ON ops.interventions (tour_id, target_id, op_type) WHERE tour_id IS NOT NULL AND target_id IS NOT NULL AND status <> 'REJECTED';
CREATE INDEX interventions_geom_ix ON ops.interventions USING gist (geom); CREATE INDEX interventions_time_ix ON ops.interventions (performed_at DESC); CREATE INDEX interventions_sector_ix ON ops.interventions (sector_id, activity); CREATE INDEX interventions_pending_ix ON ops.interventions (submitted_at) WHERE status = 'SUBMITTED';
CREATE TABLE ops.intervention_evidence (
  intervention_id uuid NOT NULL REFERENCES ops.interventions, stage text NOT NULL CHECK (stage IN ('BEFORE','AFTER')), file_id uuid NOT NULL UNIQUE REFERENCES ops.files, sha256 bytea NOT NULL, PRIMARY KEY (intervention_id, stage),
  CONSTRAINT evidence_same_image UNIQUE (intervention_id, sha256));
CREATE FUNCTION ops.evidence_hash() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN SELECT sha256 INTO NEW.sha256 FROM ops.files WHERE id = NEW.file_id; RETURN NEW; END $$;
CREATE TRIGGER evidence_hash BEFORE INSERT OR UPDATE ON ops.intervention_evidence FOR EACH ROW EXECUTE FUNCTION ops.evidence_hash();

-- ───────────── workflow guards: the last line of defence under the API ─────────────
CREATE FUNCTION ops.status_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE allowed boolean; subject text := coalesce(to_jsonb(OLD)->>'ref', to_jsonb(OLD)->>'code');
BEGIN
  IF TG_ARGV[0] <> 'container' AND OLD.status = 'CLOSED' THEN RAISE EXCEPTION 'ALREADY_CLOSED: %', subject USING ERRCODE = 'P0001'; END IF;
  IF NEW.status <> OLD.status THEN
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM ops.%I WHERE from_status = $1 AND to_status = $2)', TG_ARGV[0] || '_transitions') INTO allowed USING OLD.status, NEW.status;
    IF NOT allowed THEN RAISE EXCEPTION 'INVALID_TRANSITION: % % -> %', subject, OLD.status, NEW.status USING ERRCODE = 'P0001'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER status_guard BEFORE UPDATE ON ops.collection_tours FOR EACH ROW EXECUTE FUNCTION ops.status_guard('tour');
CREATE TRIGGER status_guard BEFORE UPDATE ON ops.work_orders FOR EACH ROW EXECUTE FUNCTION ops.status_guard('order');
CREATE TRIGGER status_guard BEFORE UPDATE ON ops.containers FOR EACH ROW EXECUTE FUNCTION ops.status_guard('container');
CREATE FUNCTION ops.tour_unloading_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'COMPLETED' AND OLD.status = 'IN_PROGRESS' AND NOT EXISTS (SELECT 1 FROM ops.interventions WHERE tour_id = NEW.id) THEN RAISE EXCEPTION 'TOUR_NO_OPERATION' USING ERRCODE = 'P0001'; END IF;
  IF NEW.status = 'VERIFIED' AND NOT EXISTS (SELECT 1 FROM ops.waste_records WHERE tour_id = NEW.id) THEN RAISE EXCEPTION 'TOUR_NO_UNLOADING' USING ERRCODE = 'P0001'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tour_unloading_guard BEFORE UPDATE OF status ON ops.collection_tours FOR EACH ROW EXECUTE FUNCTION ops.tour_unloading_guard();
-- Operations are never erased, only cancelled, rejected or retired.
CREATE FUNCTION ops.no_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'DELETE_FORBIDDEN: %', TG_TABLE_NAME USING ERRCODE = 'P0001'; END $$;
DO $$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['employees','teams','sectors','sector_versions','vehicles','gps_devices','fuel_records','sector_assignments','files','collection_points','containers','lighting_assets','green_spaces','qr_codes','collection_tours','weighbridge_records','waste_records','work_orders','maintenance_records','interventions','intervention_evidence'] LOOP
    EXECUTE format('CREATE TRIGGER no_delete BEFORE DELETE ON ops.%I FOR EACH ROW EXECUTE FUNCTION ops.no_delete()', r);
  END LOOP; END $$;

-- ───────────── notifications, idempotency, audit ─────────────
CREATE TABLE ops.notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES auth.users, kind text NOT NULL, level text NOT NULL CHECK (level IN ('critical','warning','info')), subject text NOT NULL, link text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(), read_at timestamptz);
CREATE INDEX notifications_unread_ix ON ops.notifications (user_id, created_at DESC) WHERE read_at IS NULL;
CREATE TABLE ops.idempotency_keys (key uuid NOT NULL, user_id uuid NOT NULL REFERENCES auth.users, request_sha256 bytea NOT NULL, status_code int, response jsonb, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (user_id, key));
CREATE TABLE audit.log (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(), user_id uuid REFERENCES auth.users, username text NOT NULL, action text NOT NULL, entity text NOT NULL, entity_id text NOT NULL, label text NOT NULL DEFAULT '', changes jsonb NOT NULL DEFAULT '{}', ip inet, correlation_id text);
CREATE INDEX audit_entity_ix ON audit.log (entity, entity_id, at DESC); CREATE INDEX audit_time_ix ON audit.log (at DESC);
CREATE FUNCTION audit.immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'AUDIT_IMMUTABLE' USING ERRCODE = 'P0001'; END $$;
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON audit.log FOR EACH ROW EXECUTE FUNCTION audit.immutable();
CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON audit.log FOR EACH STATEMENT EXECUTE FUNCTION audit.immutable();
