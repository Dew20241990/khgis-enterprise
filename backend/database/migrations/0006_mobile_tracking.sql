-- Phone tracking during a tour: sessions, points kept as the phone recorded them, and the list of those who consulted them.
SELECT set_config('ops.action', 'migration', true);

-- One session: one employee, one vehicle, one tour. The phone chooses the identifier, so that a repeated start is the same session.
CREATE TABLE ops.tracking_sessions (
  id uuid PRIMARY KEY, ref text NOT NULL UNIQUE, employee_id uuid NOT NULL REFERENCES ops.employees, user_id uuid NOT NULL REFERENCES auth.users, vehicle_id uuid NOT NULL REFERENCES ops.vehicles, tour_id uuid NOT NULL REFERENCES ops.collection_tours,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','ENDED')), started_at timestamptz NOT NULL, ended_at timestamptz, end_reason text NOT NULL DEFAULT '' CHECK (end_reason IN ('','USER','OFFICE')), closed_by uuid REFERENCES auth.users, close_note text NOT NULL DEFAULT '',
  -- What the phone says it still holds, and the number of points it will have sent once finished: the difference is work still to be synchronised.
  pending int NOT NULL DEFAULT 0 CHECK (pending >= 0), expected int CHECK (expected >= 0), received int NOT NULL DEFAULT 0 CHECK (received >= 0), last_contact_at timestamptz NOT NULL DEFAULT now(),
  last_geom geometry(Point,4326), last_point_at timestamptz, last_accuracy_m real, last_speed_ms real, last_heading_deg real,
  device text NOT NULL DEFAULT '', app_version text NOT NULL DEFAULT '', notice_accepted_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'ENDED') = (ended_at IS NOT NULL)), CHECK (ended_at IS NULL OR ended_at >= started_at), CHECK ((status = 'ENDED') = (end_reason <> '')), CHECK (end_reason <> 'OFFICE' OR (closed_by IS NOT NULL AND btrim(close_note) <> '')));
CREATE UNIQUE INDEX tracking_employee_active ON ops.tracking_sessions (employee_id) WHERE status = 'ACTIVE';
CREATE UNIQUE INDEX tracking_vehicle_active ON ops.tracking_sessions (vehicle_id) WHERE status = 'ACTIVE';
CREATE INDEX tracking_started_ix ON ops.tracking_sessions (started_at DESC); CREATE INDEX tracking_tour_ix ON ops.tracking_sessions (tour_id);

-- (session, seq) is the identity of a point: sending it twice changes nothing. recorded_at is the time given by the phone's receiver.
CREATE TABLE ops.tracking_points (
  session_id uuid NOT NULL REFERENCES ops.tracking_sessions, seq int NOT NULL CHECK (seq > 0), geom geometry(Point,4326) NOT NULL, accuracy_m real CHECK (accuracy_m >= 0), speed_ms real CHECK (speed_ms >= 0), heading_deg real CHECK (heading_deg >= 0 AND heading_deg <= 360),
  recorded_at timestamptz NOT NULL, received_at timestamptz NOT NULL DEFAULT now(), source text NOT NULL DEFAULT 'MOBILE_GPS' CHECK (source = 'MOBILE_GPS'), simulated boolean NOT NULL DEFAULT false, PRIMARY KEY (session_id, seq));
CREATE INDEX tracking_points_time_ix ON ops.tracking_points (session_id, recorded_at);
CREATE FUNCTION ops.tracking_point_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'TRACK_IMMUTABLE' USING ERRCODE = 'P0001'; END $$;
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON ops.tracking_points FOR EACH ROW EXECUTE FUNCTION ops.tracking_point_guard();
CREATE FUNCTION ops.tracking_session_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'DELETE_FORBIDDEN: %', TG_TABLE_NAME USING ERRCODE = 'P0001'; END IF;
  IF (NEW.employee_id, NEW.user_id, NEW.vehicle_id, NEW.tour_id, NEW.started_at) IS DISTINCT FROM (OLD.employee_id, OLD.user_id, OLD.vehicle_id, OLD.tour_id, OLD.started_at) OR (OLD.status = 'ENDED' AND (NEW.status, NEW.ended_at) IS DISTINCT FROM (OLD.status, OLD.ended_at)) THEN RAISE EXCEPTION 'TRACK_IMMUTABLE' USING ERRCODE = 'P0001'; END IF;
  RETURN NEW; END $$;
CREATE TRIGGER guard BEFORE UPDATE OR DELETE ON ops.tracking_sessions FOR EACH ROW EXECUTE FUNCTION ops.tracking_session_guard();
CREATE TRIGGER zz_touch BEFORE UPDATE ON ops.tracking_sessions FOR EACH ROW EXECUTE FUNCTION ops.touch();
-- The journal notes the start and the end, not each delivery of points.
CREATE TRIGGER zz_audit_start AFTER INSERT ON ops.tracking_sessions FOR EACH ROW EXECUTE FUNCTION audit.capture();
CREATE TRIGGER zz_audit_end AFTER UPDATE OF status ON ops.tracking_sessions FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION audit.capture();

-- Who looked at the positions of whom. LIVE is noted once per hour and person, TRACK and LIST at each consultation.
CREATE TABLE ops.tracking_access (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(), user_id uuid NOT NULL REFERENCES auth.users, kind text NOT NULL CHECK (kind IN ('LIVE','LIST','TRACK','EXPORT')), session_id uuid REFERENCES ops.tracking_sessions, detail text NOT NULL DEFAULT '', ip text NOT NULL DEFAULT '');
CREATE INDEX tracking_access_ix ON ops.tracking_access (at DESC);
CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON ops.tracking_access FOR EACH ROW EXECUTE FUNCTION ops.tracking_point_guard();

INSERT INTO auth.permissions (code) VALUES ('tracking.record'), ('tracking.live'), ('tracking.history'), ('tracking.close');
INSERT INTO auth.role_permissions (role_code, permission_code) SELECT r, unnest(p) FROM (VALUES
  ('SYSTEM_ADMIN', ARRAY['tracking.live','tracking.history','tracking.close']), ('GENERAL_MANAGER', ARRAY['tracking.live','tracking.history']), ('DEPARTMENT_MANAGER', ARRAY['tracking.live','tracking.history','tracking.close']),
  ('FLEET_MANAGER', ARRAY['tracking.live','tracking.history','tracking.close']), ('OPERATIONS_SUPERVISOR', ARRAY['tracking.live']), ('WASTE_MANAGER', ARRAY['tracking.live']),
  ('DRIVER', ARRAY['tracking.record']), ('TEAM_LEADER', ARRAY['tracking.record'])) x(r, p) ON CONFLICT DO NOTHING;

-- ACTIVE: heard from within three minutes. OFFLINE: silent for longer. SYNC_PENDING: finished, points still on the phone. COMPLETED: finished, all received.
CREATE FUNCTION api.tracking_state(s ops.tracking_sessions) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN s.status = 'ACTIVE' THEN CASE WHEN s.last_contact_at > now() - interval '3 minutes' THEN 'ACTIVE' ELSE 'OFFLINE' END WHEN s.received < s.expected OR (s.expected IS NULL AND s.pending > 0) THEN 'SYNC_PENDING' ELSE 'COMPLETED' END $$;
CREATE VIEW api."trackingSessions" AS SELECT s.id::text, s.started_at AS at, jsonb_build_object('id', s.id, 'ref', s.ref, 'employeeId', s.employee_id, 'employeeAr', e.name_ar, 'employeeFr', e.name_fr, 'vehicleId', s.vehicle_id, 'vehicleCode', v.code, 'registration', v.registration, 'tourId', s.tour_id, 'tourRef', t.ref, 'sectorCode', t.sector_code,
  'state', api.tracking_state(s), 'status', s.status, 'startedAt', s.started_at, 'endedAt', s.ended_at, 'endReason', s.end_reason, 'closeNote', s.close_note, 'pending', CASE WHEN s.expected IS NULL THEN s.pending ELSE greatest(s.expected - s.received, 0) END, 'received', s.received, 'expected', s.expected, 'lastContactAt', s.last_contact_at,
  'last', CASE WHEN s.last_geom IS NOT NULL THEN jsonb_build_object('lat', ST_Y(s.last_geom), 'lng', ST_X(s.last_geom), 'recordedAt', s.last_point_at, 'accuracyM', s.last_accuracy_m, 'speedMs', s.last_speed_ms, 'headingDeg', s.last_heading_deg) END, 'source', 'MOBILE_GPS', 'device', s.device, 'appVersion', s.app_version) AS doc
  FROM ops.tracking_sessions s JOIN ops.employees e ON e.id = s.employee_id JOIN ops.vehicles v ON v.id = s.vehicle_id JOIN ops.collection_tours t ON t.id = s.tour_id;

GRANT SELECT, INSERT, UPDATE ON ops.tracking_sessions TO oures_api; GRANT SELECT, INSERT ON ops.tracking_points, ops.tracking_access TO oures_api; GRANT SELECT ON api."trackingSessions" TO oures_api;
