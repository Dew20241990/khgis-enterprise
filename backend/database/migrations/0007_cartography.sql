-- Reliability of every map record, reference maps laid under the records, road classes and public facilities.
SELECT set_config('ops.action', 'migration', true);

ALTER TABLE ops.streets DROP CONSTRAINT streets_type_check, ADD CONSTRAINT streets_type_check CHECK (type IN ('street','avenue','road','alley','path','national_road','wilaya_road','communal_road'));
ALTER TABLE ops.map_assets DROP CONSTRAINT map_assets_type_check, ADD CONSTRAINT map_assets_type_check CHECK (type IN ('office','depot','workshop','water_point','electrical_cabinet','tree','bench','sign','other',
  'administration','court','security','civil_protection','hospital','clinic','school','university','mosque','cemetery','post_office','market','youth_center','sports','bus_station','taxi_station','parking','fuel_station'));

-- One line per record of any layer. A record without a line is UNVERIFIED. The journal keeps every earlier state.
CREATE TABLE ops.feature_quality (
  layer text NOT NULL CHECK (layer IN ('communeBoundaries','sectors','neighborhoods','streets','routes','points','containers','lighting','green','assets','centers')), record_id uuid NOT NULL,
  status text NOT NULL CHECK (status IN ('VERIFIED_OFFICIAL','REFERENCE_DIGITIZED','PRELIMINARY','UNVERIFIED')), source text NOT NULL DEFAULT '', digitized_on date, accuracy_m real CHECK (accuracy_m >= 0), source_crs text NOT NULL DEFAULT 'EPSG:4326' CHECK (source_crs ~ '^EPSG:[0-9]{4,6}$'),
  reference text NOT NULL DEFAULT '', set_by uuid REFERENCES auth.users, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (layer, record_id),
  CONSTRAINT quality_reference CHECK (status <> 'VERIFIED_OFFICIAL' OR (btrim(reference) <> '' AND set_by IS NOT NULL)));
CREATE FUNCTION ops.quality_audit() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, ops AS $$ BEGIN
  IF TG_OP = 'INSERT' OR (OLD.status, OLD.accuracy_m, OLD.reference, OLD.source) IS DISTINCT FROM (NEW.status, NEW.accuracy_m, NEW.reference, NEW.source) THEN
    PERFORM audit.write('quality', 'feature_quality', NEW.record_id::text, NEW.layer, jsonb_build_object('status', jsonb_build_object('from', CASE WHEN TG_OP = 'UPDATE' THEN OLD.status END, 'to', NEW.status), 'reference', jsonb_build_object('from', CASE WHEN TG_OP = 'UPDATE' THEN OLD.reference END, 'to', NEW.reference)));
  END IF; RETURN NULL; END $$;
CREATE TRIGGER zz_audit AFTER INSERT OR UPDATE ON ops.feature_quality FOR EACH ROW EXECUTE FUNCTION ops.quality_audit();
CREATE TRIGGER zz_touch BEFORE UPDATE ON ops.feature_quality FOR EACH ROW EXECUTE FUNCTION ops.touch();
-- An official shape that someone changes is no longer the official one.
CREATE FUNCTION ops.quality_after_move() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, ops AS $$ BEGIN
  IF NEW.geom IS NOT NULL AND (OLD.geom IS NULL OR NOT ST_OrderingEquals(OLD.geom, NEW.geom)) THEN UPDATE ops.feature_quality SET status = 'PRELIMINARY' WHERE record_id = NEW.id AND status = 'VERIFIED_OFFICIAL'; END IF; RETURN NULL; END $$;
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['sectors','neighborhoods','streets','routes','collection_points','containers','lighting_assets','green_spaces','map_assets','unloading_centers'] LOOP
  EXECUTE format('CREATE TRIGGER quality_after_move AFTER UPDATE OF geom ON ops.%I FOR EACH ROW EXECUTE FUNCTION ops.quality_after_move()', t); END LOOP; END $$;
-- Boundaries already declared official keep that state, with the source given at the time.
INSERT INTO ops.feature_quality (layer, record_id, status, source, digitized_on, reference, set_by) SELECT 'communeBoundaries', id, CASE WHEN status = 'VERIFIED' AND imported_by IS NOT NULL THEN 'VERIFIED_OFFICIAL' ELSE 'UNVERIFIED' END, source, imported_at::date, source, imported_by FROM geo.commune_boundaries WHERE status <> 'REPLACED' AND btrim(source) <> '';

-- A scanned or photographed map, straightened and placed on the earth outside the platform. It is a background to compare with, never a record.
CREATE TABLE ops.reference_maps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL CHECK (btrim(name) <> ''), file_id uuid NOT NULL REFERENCES ops.files, extent geometry(Polygon,4326) NOT NULL, source text NOT NULL CHECK (btrim(source) <> ''), licence_note text NOT NULL DEFAULT '', map_date text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'UNVERIFIED' CHECK (status IN ('REFERENCE_DIGITIZED','PRELIMINARY','UNVERIFIED')), method text NOT NULL, source_crs text NOT NULL CHECK (source_crs ~ '^EPSG:[0-9]{4,6}$'), control_points jsonb NOT NULL CHECK (jsonb_typeof(control_points) = 'array' AND jsonb_array_length(control_points) >= 3), rmse_m real NOT NULL CHECK (rmse_m >= 0), max_error_m real NOT NULL CHECK (max_error_m >= rmse_m),
  notes text NOT NULL DEFAULT '', enabled boolean NOT NULL DEFAULT true, created_by uuid REFERENCES auth.users, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TRIGGER zz_audit AFTER INSERT OR UPDATE ON ops.reference_maps FOR EACH ROW EXECUTE FUNCTION audit.capture(); CREATE TRIGGER zz_touch BEFORE UPDATE ON ops.reference_maps FOR EACH ROW EXECUTE FUNCTION ops.touch(); CREATE TRIGGER no_delete BEFORE DELETE ON ops.reference_maps FOR EACH ROW EXECUTE FUNCTION ops.no_delete();

INSERT INTO auth.permissions (code) VALUES ('gis.verify'); INSERT INTO auth.role_permissions (role_code, permission_code) VALUES ('SYSTEM_ADMIN','gis.verify'), ('GIS_ADMIN','gis.verify');

CREATE VIEW api."featureQuality" AS SELECT q.layer || ':' || q.record_id AS id, q.updated_at AS at, jsonb_build_object('id', q.layer || ':' || q.record_id, 'layer', q.layer, 'recordId', q.record_id, 'status', q.status, 'source', q.source, 'digitizedOn', q.digitized_on, 'accuracyM', q.accuracy_m, 'sourceCrs', q.source_crs, 'reference', q.reference, 'setBy', api.uname(q.set_by), 'updatedAt', q.updated_at) AS doc FROM ops.feature_quality q;
CREATE VIEW api."referenceMaps" AS SELECT r.id::text, r.created_at AS at, api.meta(r.created_at, r.updated_at, r.xmin) || jsonb_build_object('id', r.id, 'name', r.name, 'fileId', r.file_id, 'bounds', jsonb_build_array(ST_XMin(r.extent), ST_YMin(r.extent), ST_XMax(r.extent), ST_YMax(r.extent)), 'source', r.source, 'licenceNote', r.licence_note, 'mapDate', r.map_date, 'status', r.status, 'method', r.method, 'sourceCrs', r.source_crs, 'controlPoints', r.control_points, 'rmseM', r.rmse_m, 'maxErrorM', r.max_error_m, 'notes', r.notes, 'enabled', r.enabled, 'createdBy', api.uname(r.created_by)) AS doc FROM ops.reference_maps r;
GRANT SELECT ON api."featureQuality", api."referenceMaps" TO oures_api; GRANT SELECT, INSERT, UPDATE ON ops.feature_quality, ops.reference_maps TO oures_api;
