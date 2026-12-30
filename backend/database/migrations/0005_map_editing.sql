-- Interactive map: neighbourhoods, streets, collection routes and other assets; history of positions; archive and controlled deletion; layer access and map providers.
SELECT set_config('ops.action', 'migration', true);

-- ───────────── new spatial layers ─────────────
CREATE TABLE ops.neighborhoods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, name_ar text NOT NULL CHECK (btrim(name_ar) <> ''), name_fr text NOT NULL DEFAULT '', type text NOT NULL DEFAULT 'neighborhood' CHECK (type IN ('neighborhood','district','housing_estate','industrial_zone','rural')),
  commune_id text NOT NULL REFERENCES geo.communes, sector_id uuid REFERENCES ops.sectors, geom geometry(MultiPolygon,4326) NOT NULL CHECK (ST_IsValid(geom) AND NOT ST_IsEmpty(geom)), source text NOT NULL, notes text NOT NULL DEFAULT '',
  archived_at timestamptz, archive_reason text NOT NULL DEFAULT '', created_by uuid REFERENCES auth.users, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE ops.streets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, name_ar text NOT NULL CHECK (btrim(name_ar) <> ''), name_fr text NOT NULL DEFAULT '', type text NOT NULL DEFAULT 'street' CHECK (type IN ('street','avenue','road','alley','path')),
  commune_id text NOT NULL REFERENCES geo.communes, sector_id uuid REFERENCES ops.sectors, geom geometry(MultiLineString,4326) NOT NULL CHECK (ST_IsValid(geom) AND NOT ST_IsEmpty(geom)), source text NOT NULL, notes text NOT NULL DEFAULT '',
  archived_at timestamptz, archive_reason text NOT NULL DEFAULT '', created_by uuid REFERENCES auth.users, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE ops.routes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, name_ar text NOT NULL CHECK (btrim(name_ar) <> ''), name_fr text NOT NULL DEFAULT '', type text NOT NULL DEFAULT 'collection' CHECK (type IN ('collection','sweeping','transfer')),
  commune_id text NOT NULL REFERENCES geo.communes, sector_id uuid REFERENCES ops.sectors, geom geometry(MultiLineString,4326) NOT NULL CHECK (ST_IsValid(geom) AND NOT ST_IsEmpty(geom)), source text NOT NULL, notes text NOT NULL DEFAULT '',
  archived_at timestamptz, archive_reason text NOT NULL DEFAULT '', created_by uuid REFERENCES auth.users, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE ops.map_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, name_ar text NOT NULL CHECK (btrim(name_ar) <> ''), name_fr text NOT NULL DEFAULT '', type text NOT NULL DEFAULT 'other' CHECK (type IN ('office','depot','workshop','water_point','electrical_cabinet','tree','bench','sign','other')),
  commune_id text NOT NULL REFERENCES geo.communes, sector_id uuid REFERENCES ops.sectors, geom geometry(Point,4326) NOT NULL, source text NOT NULL, notes text NOT NULL DEFAULT '',
  archived_at timestamptz, archive_reason text NOT NULL DEFAULT '', created_by uuid REFERENCES auth.users, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX neighborhoods_geom_ix ON ops.neighborhoods USING gist (geom); CREATE INDEX streets_geom_ix ON ops.streets USING gist (geom); CREATE INDEX routes_geom_ix ON ops.routes USING gist (geom); CREATE INDEX map_assets_geom_ix ON ops.map_assets USING gist (geom);

ALTER TABLE ops.collection_tours ADD COLUMN route_id uuid REFERENCES ops.routes;
ALTER TABLE ops.collection_points ADD COLUMN archived_at timestamptz, ADD COLUMN archive_reason text NOT NULL DEFAULT '';
ALTER TABLE ops.green_spaces ADD COLUMN archived_at timestamptz, ADD COLUMN archive_reason text NOT NULL DEFAULT '';
ALTER TABLE ops.lighting_assets ADD COLUMN archived_at timestamptz, ADD COLUMN archive_reason text NOT NULL DEFAULT '', ADD COLUMN street_id uuid REFERENCES ops.streets, ADD COLUMN pole_condition text NOT NULL DEFAULT 'UNVERIFIED' CHECK (pole_condition IN ('UNVERIFIED','GOOD','DAMAGED','LEANING','MISSING'));
-- A container already in the street before the platform existed: seen and located on a date, with no invented delivery date.
ALTER TABLE ops.containers ADD COLUMN surveyed_on date, DROP CONSTRAINT container_in_service_is_proven,
  ADD CONSTRAINT container_in_service_is_proven CHECK (status NOT IN ('INSTALLED','ACTIVE') OR (geom IS NOT NULL AND (surveyed_on IS NOT NULL OR (installed_on IS NOT NULL AND distributed_on IS NOT NULL))));

-- ───────────── every earlier position or shape is kept ─────────────
CREATE TABLE ops.geometry_history (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, entity text NOT NULL, record_id uuid NOT NULL, geom geometry(Geometry,4326) NOT NULL, reason text NOT NULL DEFAULT '', changed_by uuid REFERENCES auth.users, changed_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX geometry_history_ix ON ops.geometry_history (record_id, id);
CREATE FUNCTION ops.keep_geometry() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, ops AS $$ BEGIN
  IF OLD.geom IS NOT NULL AND (NEW.geom IS NULL OR NOT ST_OrderingEquals(OLD.geom, NEW.geom)) THEN
    INSERT INTO ops.geometry_history (entity, record_id, geom, reason, changed_by) VALUES (TG_TABLE_NAME, OLD.id, OLD.geom, coalesce(current_setting('ops.reason', true), ''), nullif(current_setting('ops.user_id', true), '')::uuid);
  END IF; RETURN NULL; END $$;

-- ───────────── archive, and deletion of a record entered by mistake ─────────────
-- Deletion works only when the API announces it for this record, and foreign keys refuse it as soon as the record was used. The journal keeps the whole row.
CREATE FUNCTION ops.delete_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF current_setting('ops.delete', true) IS DISTINCT FROM OLD.id::text THEN RAISE EXCEPTION 'DELETE_FORBIDDEN: %', TG_TABLE_NAME USING ERRCODE = 'P0001'; END IF;
  PERFORM audit.write('delete', TG_TABLE_NAME, OLD.id::text, OLD.code, jsonb_build_object('record', jsonb_build_object('from', to_jsonb(OLD) - 'geom' || jsonb_build_object('geom', ST_AsText(OLD.geom)), 'to', NULL), 'reason', jsonb_build_object('from', NULL, 'to', current_setting('ops.reason', true))));
  RETURN OLD; END $$;
CREATE FUNCTION ops.archive_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF OLD.archived_at IS NOT NULL AND NEW.archived_at IS NOT NULL THEN RAISE EXCEPTION 'RECORD_ARCHIVED' USING ERRCODE = 'P0001'; END IF;
  IF NEW.archived_at IS NOT NULL AND btrim(NEW.archive_reason) = '' THEN RAISE EXCEPTION 'REASON_REQUIRED' USING ERRCODE = 'P0001'; END IF;
  RETURN NEW; END $$;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['neighborhoods','streets','routes','map_assets'] LOOP
    EXECUTE format('CREATE TRIGGER zz_audit AFTER INSERT OR UPDATE ON ops.%I FOR EACH ROW EXECUTE FUNCTION audit.capture()', t);
    EXECUTE format('CREATE TRIGGER zz_touch BEFORE UPDATE ON ops.%I FOR EACH ROW EXECUTE FUNCTION ops.touch()', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['collection_points','green_spaces','lighting_assets'] LOOP EXECUTE format('DROP TRIGGER no_delete ON ops.%I', t); END LOOP;
  FOREACH t IN ARRAY ARRAY['neighborhoods','streets','routes','map_assets','collection_points','green_spaces','lighting_assets'] LOOP
    EXECUTE format('CREATE TRIGGER delete_guard BEFORE DELETE ON ops.%I FOR EACH ROW EXECUTE FUNCTION ops.delete_guard()', t);
    EXECUTE format('CREATE TRIGGER archive_guard BEFORE UPDATE ON ops.%I FOR EACH ROW EXECUTE FUNCTION ops.archive_guard()', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['neighborhoods','streets','routes','map_assets','collection_points','green_spaces','lighting_assets','containers'] LOOP
    EXECUTE format('CREATE TRIGGER keep_geometry AFTER UPDATE OF geom ON ops.%I FOR EACH ROW EXECUTE FUNCTION ops.keep_geometry()', t);
  END LOOP; END $$;

-- A commune boundary drawn or changed on the map keeps every earlier version; it can also be withdrawn, with its reason.
ALTER TABLE geo.commune_boundaries ADD COLUMN withdrawn_reason text NOT NULL DEFAULT '';

-- ───────────── configuration of the map ─────────────
-- roles NULL: every account that may consult operations. Otherwise the server refuses the layer's data to the other roles.
CREATE TABLE ops.map_layers (id text PRIMARY KEY, resource text NOT NULL, roles text[], shown boolean NOT NULL DEFAULT true, position int NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(), CHECK (roles IS NULL OR cardinality(roles) > 0));
INSERT INTO ops.map_layers (id, resource, shown, position) VALUES ('outlines','outlines',true,1), ('boundaries','communeBoundaries',true,2), ('sectors','sectors',true,3), ('neighborhoods','neighborhoods',true,4), ('streets','streets',true,5), ('routes','routes',false,6), ('points','points',true,7), ('spots','points',true,8), ('containers','containers',true,9),
 ('lighting','lighting',true,10), ('green','green',true,11), ('assets','assets',true,12), ('centers','centers',true,13), ('orders','workOrders',true,14), ('interventions','interventions',false,15), ('vehicles','vehicleLocations',false,16);
CREATE TABLE ops.map_providers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, name text NOT NULL CHECK (btrim(name) <> ''), kind text NOT NULL CHECK (kind IN ('streets','satellite','hybrid')), url text NOT NULL, overlay_urls text[] NOT NULL DEFAULT '{}', attribution text NOT NULL CHECK (btrim(attribution) <> ''),
  max_zoom int NOT NULL DEFAULT 19 CHECK (max_zoom BETWEEN 1 AND 22), enabled boolean NOT NULL DEFAULT true, licence_confirmed boolean NOT NULL DEFAULT false, licence_note text NOT NULL DEFAULT '', position int NOT NULL DEFAULT 100, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT provider_licence CHECK (NOT licence_confirmed OR btrim(licence_note) <> ''));
INSERT INTO ops.map_providers (code, name, kind, url, overlay_urls, attribution, position) VALUES
 ('osm', 'OpenStreetMap', 'streets', 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', '{}', '© OpenStreetMap contributors', 1),
 ('esri_sat', 'Esri World Imagery', 'satellite', 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', '{}', 'Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community', 2),
 ('esri_hybrid', 'Esri World Imagery + labels', 'hybrid', 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', ARRAY['https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}','https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}'], 'Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community', 3);
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['map_layers','map_providers'] LOOP
  EXECUTE format('CREATE TRIGGER zz_audit AFTER INSERT OR UPDATE ON ops.%I FOR EACH ROW EXECUTE FUNCTION audit.capture()', t); EXECUTE format('CREATE TRIGGER zz_touch BEFORE UPDATE ON ops.%I FOR EACH ROW EXECUTE FUNCTION ops.touch()', t); END LOOP; END $$;

INSERT INTO auth.permissions (code) VALUES ('gis.edit'), ('gis.delete'), ('gis.configure'), ('gis.export');
INSERT INTO auth.role_permissions (role_code, permission_code) SELECT r, unnest(p) FROM (VALUES ('SYSTEM_ADMIN', ARRAY['gis.edit','gis.delete','gis.configure','gis.export']), ('GIS_ADMIN', ARRAY['gis.edit','gis.delete','gis.configure','gis.export','container.manage']), ('GENERAL_MANAGER', ARRAY['gis.export']), ('DEPARTMENT_MANAGER', ARRAY['gis.export'])) x(r, p) ON CONFLICT DO NOTHING;

-- ───────────── read models ─────────────
CREATE FUNCTION api.feature(id uuid, code text, ar text, fr text, type text, commune text, sector uuid, source text, notes text, archived timestamptz, reason text, author uuid) RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object('id', id, 'code', code, 'nameAr', ar, 'nameFr', fr, 'type', type, 'communeId', commune, 'sectorId', sector, 'source', source, 'notes', notes, 'archivedAt', archived, 'archiveReason', reason, 'createdBy', api.uname(author)) $$;
CREATE VIEW api.neighborhoods AS SELECT x.id::text, x.created_at AS at, api.meta(x.created_at, x.updated_at, x.xmin) || api.feature(x.id, x.code, x.name_ar, x.name_fr, x.type, x.commune_id, x.sector_id, x.source, x.notes, x.archived_at, x.archive_reason, x.created_by) || jsonb_build_object('geometry', api.gj(x.geom), 'areaM2', round(ST_Area(x.geom::geography))) AS doc FROM ops.neighborhoods x;
CREATE VIEW api.streets AS SELECT x.id::text, x.created_at AS at, api.meta(x.created_at, x.updated_at, x.xmin) || api.feature(x.id, x.code, x.name_ar, x.name_fr, x.type, x.commune_id, x.sector_id, x.source, x.notes, x.archived_at, x.archive_reason, x.created_by) || jsonb_build_object('geometry', api.gj(x.geom), 'lengthM', round(ST_Length(x.geom::geography))) AS doc FROM ops.streets x;
CREATE VIEW api.routes AS SELECT x.id::text, x.created_at AS at, api.meta(x.created_at, x.updated_at, x.xmin) || api.feature(x.id, x.code, x.name_ar, x.name_fr, x.type, x.commune_id, x.sector_id, x.source, x.notes, x.archived_at, x.archive_reason, x.created_by) || jsonb_build_object('geometry', api.gj(x.geom), 'lengthM', round(ST_Length(x.geom::geography))) AS doc FROM ops.routes x;
CREATE VIEW api.assets AS SELECT x.id::text, x.created_at AS at, api.meta(x.created_at, x.updated_at, x.xmin) || api.feature(x.id, x.code, x.name_ar, x.name_fr, x.type, x.commune_id, x.sector_id, x.source, x.notes, x.archived_at, x.archive_reason, x.created_by) || jsonb_build_object('lat', ST_Y(x.geom), 'lng', ST_X(x.geom)) AS doc FROM ops.map_assets x;
-- Daïras and the wilaya are drawn from the imported commune boundaries, and only once all of theirs are there.
CREATE VIEW api.outlines AS
 SELECT 'daira:' || d.id AS id, now() AS at, jsonb_build_object('id', 'daira:' || d.id, 'kind', 'daira', 'nameAr', d.name_ar, 'nameFr', d.name_fr, 'geometry', api.gj(ST_Multi(ST_CollectionExtract(ST_Union(b.geom), 3)))) AS doc FROM geo.dairas d JOIN geo.communes c ON c.daira_id = d.id LEFT JOIN geo.commune_boundaries b ON b.commune_id = c.id AND b.status <> 'REPLACED' GROUP BY d.id, d.name_ar, d.name_fr HAVING count(*) = count(b.id)
 UNION ALL SELECT 'wilaya', now(), jsonb_build_object('id', 'wilaya', 'kind', 'wilaya', 'nameAr', 'ولاية خنشلة', 'nameFr', 'Wilaya de Khenchela', 'geometry', api.gj(ST_Multi(ST_CollectionExtract(ST_Union(b.geom), 3)))) FROM geo.communes c LEFT JOIN geo.commune_boundaries b ON b.commune_id = c.id AND b.status <> 'REPLACED' HAVING count(*) = count(b.id);
CREATE VIEW api."mapLayers" AS SELECT m.id, m.updated_at AS at, jsonb_build_object('id', m.id, 'resource', m.resource, 'roles', to_jsonb(m.roles), 'shown', m.shown, 'position', m.position) AS doc FROM ops.map_layers m;
CREATE VIEW api."mapProviders" AS SELECT p.id::text, p.created_at AS at, api.meta(p.created_at, p.updated_at, p.xmin) || jsonb_build_object('id', p.id, 'code', p.code, 'name', p.name, 'kind', p.kind, 'url', p.url, 'overlayUrls', to_jsonb(p.overlay_urls), 'attribution', p.attribution, 'maxZoom', p.max_zoom, 'enabled', p.enabled, 'licenceConfirmed', p.licence_confirmed, 'licenceNote', p.licence_note, 'position', p.position) AS doc FROM ops.map_providers p;
CREATE OR REPLACE VIEW api.points AS SELECT p.id::text, p.created_at AS at, api.meta(p.created_at, p.updated_at, p.xmin) || api.loc(p.geom, p.location_source) || jsonb_build_object('id', p.id, 'code', p.code, 'type', p.type, 'nameAr', p.name_ar, 'nameFr', p.name_fr, 'communeId', p.commune_id, 'sectorId', p.sector_id, 'status', p.status, 'spotState', p.spot_state, 'resolvedAt', p.resolved_at, 'photoIds', '[]'::jsonb, 'notes', p.notes, 'archivedAt', p.archived_at, 'archiveReason', p.archive_reason) AS doc FROM ops.collection_points p;
CREATE OR REPLACE VIEW api.containers AS SELECT c.id::text, c.created_at AS at, api.meta(c.created_at, c.updated_at, c.xmin) || api.loc(c.geom, c.location_source) || jsonb_build_object('id', c.id, 'code', c.code, 'type', c.type, 'capacityL', c.capacity_l, 'material', c.material, 'communeId', c.commune_id, 'sectorId', c.sector_id, 'neighborhood', c.neighborhood, 'installedOn', c.installed_on, 'distributedOn', c.distributed_on, 'surveyedOn', c.surveyed_on, 'distributedTo', c.distributed_to, 'teamId', c.team_id, 'collectionDays', c.collection_days, 'status', c.status, 'replacedById', c.replaced_by_id, 'notes', c.notes) AS doc FROM ops.containers c;
CREATE OR REPLACE VIEW api.lighting AS SELECT l.id::text, l.created_at AS at, api.meta(l.created_at, l.updated_at, l.xmin) || api.loc(l.geom, l.location_source) || jsonb_build_object('id', l.id, 'code', l.code, 'poleRef', l.pole_ref, 'lampRef', l.lamp_ref, 'poleType', l.pole_type, 'poleCondition', l.pole_condition, 'lampTech', l.lamp_tech, 'powerW', l.power_w, 'condition', l.condition, 'conditionVerifiedAt', l.condition_verified_at, 'installedOn', l.installed_on, 'communeId', l.commune_id, 'sectorId', l.sector_id, 'streetId', l.street_id, 'teamId', l.team_id, 'notes', l.notes, 'archivedAt', l.archived_at, 'archiveReason', l.archive_reason) AS doc FROM ops.lighting_assets l;
CREATE OR REPLACE VIEW api.green AS SELECT g.id::text, g.created_at AS at, api.meta(g.created_at, g.updated_at, g.xmin) || jsonb_build_object('id', g.id, 'code', g.code, 'nameAr', g.name_ar, 'nameFr', g.name_fr, 'type', g.type, 'communeId', g.commune_id, 'sectorId', g.sector_id, 'geometry', api.gj(g.geom), 'areaM2', round(g.area_m2), 'vegetation', g.vegetation, 'condition', g.condition, 'irrigation', g.irrigation, 'teamId', g.team_id, 'notes', g.notes, 'archivedAt', g.archived_at, 'archiveReason', g.archive_reason) AS doc FROM ops.green_spaces g;

GRANT SELECT ON api.neighborhoods, api.streets, api.routes, api.assets, api.outlines, api."mapLayers", api."mapProviders", ops.geometry_history TO oures_api;
GRANT SELECT, INSERT, UPDATE, DELETE ON ops.neighborhoods, ops.streets, ops.routes, ops.map_assets TO oures_api;
GRANT DELETE ON ops.collection_points, ops.green_spaces, ops.lighting_assets TO oures_api;
GRANT SELECT, INSERT, UPDATE ON ops.map_providers TO oures_api; GRANT SELECT, UPDATE ON ops.map_layers TO oures_api;
