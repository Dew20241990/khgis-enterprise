-- Rules enforced by the database itself. Runs in one transaction and rolls back: leaves no record behind.
\set QUIET on
\set ON_ERROR_STOP on
SET client_min_messages = notice;
BEGIN;
CREATE FUNCTION pg_temp.ok(name text, cond boolean) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF cond IS NOT TRUE THEN RAISE EXCEPTION 'TEST FAILED: %', name; END IF; RAISE NOTICE 'PASS %', name; END $$;
CREATE FUNCTION pg_temp.refuses(name text, stmt text, pattern text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE msg text;
BEGIN
  BEGIN EXECUTE stmt; SET CONSTRAINTS ALL IMMEDIATE; EXCEPTION WHEN OTHERS THEN msg := SQLERRM; END;
  SET CONSTRAINTS ALL DEFERRED;
  IF msg IS NULL THEN RAISE EXCEPTION 'TEST FAILED (accepted): %', name; END IF;
  IF msg !~ pattern THEN RAISE EXCEPTION 'TEST FAILED: % -- got "%"', name, msg; END IF;
  RAISE NOTICE 'PASS %', name;
END $$;
CREATE FUNCTION pg_temp.box(x float, y float, w float DEFAULT 0.01) RETURNS geometry LANGUAGE sql AS $$ SELECT ST_Multi(ST_MakeEnvelope(x, y, x + w, y + 0.01, 4326)) $$;
CREATE FUNCTION pg_temp.u(n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;

-- fixtures (fictitious, rolled back)
INSERT INTO auth.users (id, username, display_name, password_hash) VALUES (pg_temp.u(1),'one','One','x'),(pg_temp.u(2),'two','Two','x');
INSERT INTO ops.employees (id, code, name_ar, function) VALUES (pg_temp.u(11),'E1','a','driver'),(pg_temp.u(12),'E2','b','leader');
INSERT INTO ops.teams (id, code, name_ar, activity, leader_id) VALUES (pg_temp.u(21),'T1','t','cleanliness',pg_temp.u(12)),(pg_temp.u(22),'T2','t','cleanliness',pg_temp.u(12)),(pg_temp.u(23),'T3','t','lighting',pg_temp.u(12));
INSERT INTO ops.team_members (team_id, employee_id) SELECT t, e FROM unnest(ARRAY[pg_temp.u(21),pg_temp.u(22),pg_temp.u(23)]) t, unnest(ARRAY[pg_temp.u(11),pg_temp.u(12)]) e;
INSERT INTO ops.sectors (id, code, name_ar, commune_id, geom, source) VALUES (pg_temp.u(31),'S1','s','khenchela',pg_temp.box(7.14,35.42),'test');
INSERT INTO ops.vehicles (id, code, registration, type) VALUES (pg_temp.u(41),'V1','00001 100 40','compactor'),(pg_temp.u(42),'V2','2','tipper');
INSERT INTO ops.collection_points (id, code, type, name_ar, commune_id, geom, location_source) VALUES (pg_temp.u(51),'P1','public_point','p','khenchela',ST_SetSRID(ST_Point(7.145,35.425),4326),'MANUAL');

SELECT pg_temp.ok('8 dairas and 21 communes, all pending confirmation', (SELECT count(*) FROM geo.dairas) = 8 AND (SELECT count(*) FROM geo.communes WHERE membership_status = 'PENDING') = 21);
SELECT pg_temp.ok('14 roles; auditor can only read', (SELECT count(*) FROM auth.roles) = 14 AND (SELECT array_agg(permission_code ORDER BY permission_code) FROM auth.role_permissions WHERE role_code = 'AUDITOR') = ARRAY['audit.view','ops.view','report.view']);
SELECT pg_temp.refuses('username is unique without regard to case', $$INSERT INTO auth.users (username, display_name, password_hash) VALUES ('one','x','x')$$, 'users_username_uq');

SELECT pg_temp.ok('sector area is computed on the ellipsoid', (SELECT area_m2 BETWEEN 990000 AND 1020000 FROM ops.sectors WHERE code = 'S1'));
SELECT pg_temp.ok('point-in-polygon finds the sector', ops.sector_at(ST_SetSRID(ST_Point(7.145,35.425),4326)) = pg_temp.u(31) AND ops.sector_at(ST_SetSRID(ST_Point(8,35),4326)) IS NULL);
SELECT pg_temp.refuses('self-crossing polygon', $$INSERT INTO ops.sectors (code,name_ar,commune_id,geom,source) VALUES ('X','x','khenchela',ST_GeomFromText('MULTIPOLYGON(((7 35,7.1 35.1,7.1 35,7 35.1,7 35)))',4326),'t')$$, 'check|invalid');
SELECT pg_temp.refuses('wrong coordinate system', $$INSERT INTO ops.sectors (code,name_ar,commune_id,geom,source) VALUES ('X','x','khenchela',ST_SetSRID(pg_temp.box(7,35),3857),'t')$$, 'SRID');
SELECT pg_temp.refuses('overlapping sector', $$INSERT INTO ops.sectors (code,name_ar,commune_id,geom,source) VALUES ('X','x','khenchela',pg_temp.box(7.145,35.42),'t')$$, 'GEOM_OVERLAP: S1');
INSERT INTO ops.sectors (id,code,name_ar,commune_id,geom,source) VALUES (pg_temp.u(32),'S2','s','khenchela',pg_temp.box(7.15,35.42),'t');
SELECT pg_temp.ok('shared border is not an overlap', true);
INSERT INTO geo.commune_boundaries (commune_id, geom, source, file_name, imported_by) VALUES ('khenchela', pg_temp.box(7.14,35.42,0.03),'fictitious test shape','t',pg_temp.u(1));
SELECT pg_temp.ok('uncovered area inside the commune boundary', (SELECT ST_Area(ops.uncovered_area('khenchela')::geography) BETWEEN 990000 AND 1020000));
SELECT pg_temp.refuses('boundary change needs a reason', $$UPDATE ops.sectors SET geom = pg_temp.box(7.13,35.42,0.02), geometry_version = 2 WHERE code = 'S1'$$, 'sector_versions');
SELECT set_config('ops.reason','extension',true), set_config('ops.user_id',pg_temp.u(1)::text,true) \g /dev/null
SELECT pg_temp.refuses('stale boundary edit', $$UPDATE ops.sectors SET geom = pg_temp.box(7.13,35.42,0.02) WHERE code = 'S1'$$, 'STALE_GEOMETRY');
UPDATE ops.sectors SET geom = pg_temp.box(7.13,35.42,0.02), geometry_version = 2 WHERE code = 'S1';
SELECT pg_temp.ok('previous boundary is archived automatically', (SELECT ST_Equals(geom, pg_temp.box(7.14,35.42)) AND reason = 'extension' FROM ops.sector_versions WHERE sector_id = pg_temp.u(31) AND version = 1));

SELECT pg_temp.refuses('team leader must be a member', $$INSERT INTO ops.teams (code,name_ar,activity,leader_id) VALUES ('T9','x','green',pg_temp.u(12))$$, 'teams_leader_is_member');
INSERT INTO ops.sector_assignments (sector_id,team_id,activity,leader_id,start_date,end_date,work_days,starts_at,ends_at) VALUES (pg_temp.u(31),pg_temp.u(21),'cleanliness',pg_temp.u(12),'2026-01-01','2026-06-30','{0,1}','06:00','12:00');
SELECT pg_temp.refuses('two teams on one sector and activity', $$INSERT INTO ops.sector_assignments (sector_id,team_id,activity,leader_id,start_date,work_days,starts_at,ends_at) VALUES (pg_temp.u(31),pg_temp.u(22),'cleanliness',pg_temp.u(12),'2026-06-30','{0}','06:00','12:00')$$, 'assignment_conflict');
INSERT INTO ops.sector_assignments (sector_id,team_id,activity,leader_id,start_date,work_days,starts_at,ends_at) VALUES (pg_temp.u(31),pg_temp.u(22),'cleanliness',pg_temp.u(12),'2026-07-01','{0}','06:00','12:00'),(pg_temp.u(31),pg_temp.u(23),'lighting',pg_temp.u(12),'2026-01-01','{0}','06:00','12:00');
SELECT pg_temp.ok('successive teams, and another activity, are accepted', (SELECT count(*) FROM ops.sector_assignments) = 3);
SELECT pg_temp.refuses('team outside its activity', $$INSERT INTO ops.sector_assignments (sector_id,team_id,activity,leader_id,start_date,work_days,starts_at,ends_at) VALUES (pg_temp.u(32),pg_temp.u(21),'green',pg_temp.u(12),'2026-01-01','{0}','06:00','12:00')$$, 'foreign key');

SELECT pg_temp.refuses('same registration written differently', $$INSERT INTO ops.vehicles (code,registration,type) VALUES ('V9','0000110040','tipper')$$, 'vehicles_registration_uq');
SELECT pg_temp.refuses('GPS connected without a device', $$UPDATE ops.vehicles SET gps_status='CONNECTED' WHERE code='V1'$$, 'GPS_DEVICE_REQUIRED');
INSERT INTO ops.gps_devices (code, serial, vehicle_id, installed_on) VALUES ('G1','SN',pg_temp.u(41),'2026-01-01');
SELECT pg_temp.refuses('GPS connected without telemetry', $$UPDATE ops.vehicles SET gps_status='CONNECTED' WHERE code='V1'$$, 'GPS_NO_TELEMETRY');
SELECT pg_temp.refuses('device verified without a message', $$UPDATE ops.gps_devices SET verification='VERIFIED'$$, 'check');
SELECT pg_temp.refuses('typed position presented as GPS', $$INSERT INTO ops.vehicle_positions (vehicle_id,geom,source,recorded_at) VALUES (pg_temp.u(41),ST_SetSRID(ST_Point(7,35),4326),'GPS_DEVICE',now())$$, 'check');

INSERT INTO ops.containers (id,type,capacity_l,material,commune_id) VALUES (pg_temp.u(61),'wheeled_bin',1100,'hdpe','khenchela');
SELECT pg_temp.ok('container code format', (SELECT code ~ '^OU-NAD-KH-\d{6}$' AND status = 'REGISTERED' FROM ops.containers WHERE id = pg_temp.u(61)));
SELECT pg_temp.refuses('container active straight after registration', $$UPDATE ops.containers SET status='ACTIVE', geom=ST_SetSRID(ST_Point(7,35),4326), location_source='MANUAL', installed_on='2026-01-01', distributed_on='2026-01-01' WHERE id=pg_temp.u(61)$$, 'INVALID_TRANSITION');
UPDATE ops.containers SET status='QR_GENERATED' WHERE id=pg_temp.u(61); UPDATE ops.containers SET status='READY_FOR_DISTRIBUTION' WHERE id=pg_temp.u(61);
SELECT pg_temp.refuses('distribution without a date', $$UPDATE ops.containers SET status='DISTRIBUTED' WHERE id=pg_temp.u(61)$$, 'container_distribution_is_dated');
UPDATE ops.containers SET status='DISTRIBUTED', distributed_on='2026-01-02' WHERE id=pg_temp.u(61);
SELECT pg_temp.refuses('installation without a position', $$UPDATE ops.containers SET status='INSTALLED', installed_on='2026-01-03' WHERE id=pg_temp.u(61)$$, 'container_in_service_is_proven');

INSERT INTO ops.collection_tours (id,ref,day,sector_id,sector_code,sector_version,planned_departure) SELECT pg_temp.u(70+n),'TRN-'||n,'2026-01-05',pg_temp.u(31),'S1',2,'06:00' FROM generate_series(1,2) n;
SELECT pg_temp.refuses('tour cannot start unassigned', $$UPDATE ops.collection_tours SET status='IN_PROGRESS' WHERE ref='TRN-1'$$, 'INVALID_TRANSITION');
SELECT pg_temp.refuses('assignment needs the full crew', $$UPDATE ops.collection_tours SET status='ASSIGNED', vehicle_id=pg_temp.u(41) WHERE ref='TRN-1'$$, 'tour_crew_complete');
UPDATE ops.collection_tours SET status='ASSIGNED', vehicle_id=pg_temp.u(41), driver_id=pg_temp.u(11), team_id=pg_temp.u(21), leader_id=pg_temp.u(12);
UPDATE ops.collection_tours SET status='IN_PROGRESS', actual_departure=now() WHERE ref='TRN-1';
SELECT pg_temp.refuses('one truck on two running tours', $$UPDATE ops.collection_tours SET status='IN_PROGRESS' WHERE ref='TRN-2'$$, 'tour_vehicle_busy');
SELECT pg_temp.refuses('tour completed without operation', $$UPDATE ops.collection_tours SET status='COMPLETED' WHERE ref='TRN-1'$$, 'TOUR_NO_OPERATION');
INSERT INTO ops.interventions (id,ref,client_key,activity,op_type,point_id,tour_id,performed_at,submitted_by) VALUES (pg_temp.u(81),'I1',pg_temp.u(91),'cleanliness','collection',pg_temp.u(51),pg_temp.u(71),now(),pg_temp.u(1));
SELECT pg_temp.ok('collection recorded without any QR code', (SELECT NOT qr_scanned FROM ops.interventions WHERE ref='I1'));
SELECT pg_temp.refuses('repeated submission (idempotency key)', $$INSERT INTO ops.interventions (ref,client_key,activity,op_type,performed_at,submitted_by) VALUES ('I2',pg_temp.u(91),'cleanliness','collection',now(),pg_temp.u(1))$$, 'client_key');
SELECT pg_temp.refuses('same point twice in a tour', $$INSERT INTO ops.interventions (ref,client_key,activity,op_type,point_id,tour_id,performed_at,submitted_by) VALUES ('I2',pg_temp.u(92),'cleanliness','collection',pg_temp.u(51),pg_temp.u(71),now(),pg_temp.u(1))$$, 'tour_target_once');
UPDATE ops.collection_tours SET status='COMPLETED', actual_return=now(), completed_by=pg_temp.u(1) WHERE ref='TRN-1';
SELECT pg_temp.refuses('verification without unloading', $$UPDATE ops.collection_tours SET status='VERIFIED', verified_by=pg_temp.u(2) WHERE ref='TRN-1'$$, 'TOUR_NO_UNLOADING');
SELECT pg_temp.refuses('weighbridge ticket', $$INSERT INTO ops.weighbridge_records (ticket_ref,destination,gross_t,tare_t,weighed_at,created_by) VALUES ('BP-1','CET',14.52,9.1,now(),pg_temp.u(1))$$, 'WEIGHBRIDGE_DISABLED');
SELECT pg_temp.refuses('weighbridge quantity', $$INSERT INTO ops.waste_records (ref,tour_id,kind,quantity,destination,created_by) VALUES ('W0',pg_temp.u(71),'WEIGHBRIDGE',5,'CET',pg_temp.u(1))$$, 'WEIGHBRIDGE_DISABLED');
SELECT pg_temp.refuses('manual quantity without category, centre and vehicle', $$INSERT INTO ops.waste_records (ref,quantity,unit,destination,created_by) VALUES ('W0',5,'t','CET',pg_temp.u(1))$$, 'waste_manual_is_complete');
INSERT INTO ops.unloading_centers (id,code,name_ar) VALUES (pg_temp.u(95),'CTR-T','CET');
CREATE FUNCTION pg_temp.waste(r text, q numeric, un text, tour uuid DEFAULT NULL) RETURNS uuid LANGUAGE sql AS $$ INSERT INTO ops.waste_records (ref,quantity,unit,tour_id,category_id,center_id,vehicle_id,destination,created_by) SELECT r,q,un,tour,c.id,pg_temp.u(95),v.id,'CET',pg_temp.u(1) FROM ops.waste_categories c, (SELECT id FROM ops.vehicles LIMIT 1) v WHERE c.code='household' RETURNING id $$;
SELECT pg_temp.refuses('zero quantity', $$SELECT pg_temp.waste('W0',0,'kg')$$, 'waste_records_quantity_check');
SELECT pg_temp.refuses('volume as a manual quantity', $$SELECT pg_temp.waste('W0',5,'m3')$$, 'waste_manual_is_complete');
SELECT pg_temp.waste('W1',5420,'kg'), pg_temp.waste('W2',5.42,'t');
SELECT pg_temp.ok('kilograms and tonnes give the same normalised weight, without a tour', (SELECT count(*) = 2 AND min(quantity_kg) = 5420 AND max(quantity_kg) = 5420 FROM ops.waste_records WHERE tour_id IS NULL));
SELECT pg_temp.refuses('approval by the author of the record', $$UPDATE ops.waste_records SET status='APPROVED', approved_by=pg_temp.u(1), approved_at=now() WHERE ref='W1'$$, 'waste_no_self_approval');
UPDATE ops.waste_records SET status='APPROVED', approved_by=pg_temp.u(2), approved_at=now() WHERE ref='W1';
SELECT pg_temp.refuses('change of an approved record without a correction', $$UPDATE ops.waste_records SET quantity=1 WHERE ref='W1'$$, 'CORRECTION_REQUIRED');
INSERT INTO ops.waste_corrections (id,ref,waste_id,kind,before,reason,requested_by) SELECT pg_temp.u(96),'C1',id,'VOID','{}','x',pg_temp.u(1) FROM ops.waste_records WHERE ref='W1';
SELECT pg_temp.refuses('approval of one''s own correction', $$UPDATE ops.waste_corrections SET status='APPROVED', decided_by=pg_temp.u(1), decided_at=now() WHERE ref='C1'$$, 'correction_no_self_approval');
SELECT set_config('ops.correction', pg_temp.u(96)::text, false);
SELECT pg_temp.refuses('a correction still waiting for a decision', $$UPDATE ops.waste_records SET quantity=1 WHERE ref='W1'$$, 'CORRECTION_REQUIRED');
SELECT set_config('ops.correction', '', false);
SELECT pg_temp.refuses('deletion of a quantity', $$DELETE FROM ops.waste_records WHERE ref='W2'$$, 'DELETE_FORBIDDEN');
SELECT pg_temp.waste('W3',5.42,'t',pg_temp.u(71));
SELECT pg_temp.refuses('approval by the person who completed the tour', $$UPDATE ops.collection_tours SET status='VERIFIED', verified_by=pg_temp.u(1) WHERE ref='TRN-1'$$, 'tour_no_self_approval');
UPDATE ops.collection_tours SET status='VERIFIED', verified_by=pg_temp.u(2), verified_at=now() WHERE ref='TRN-1';
UPDATE ops.collection_tours SET status='CLOSED', closed_by=pg_temp.u(2), closed_at=now() WHERE ref='TRN-1';
SELECT pg_temp.refuses('second closure', $$UPDATE ops.collection_tours SET status='CLOSED' WHERE ref='TRN-1'$$, 'ALREADY_CLOSED: TRN-1');

INSERT INTO ops.files (id,storage_key,media_type,bytes,sha256,category,uploaded_by) SELECT pg_temp.u(100+n),'ab/'||lpad(n::text,32,'0')||'.jpg','image/jpeg',10,sha256((CASE WHEN n=3 THEN 1 ELSE n END)::text::bytea),'BEFORE',pg_temp.u(1) FROM generate_series(1,3) n;
SELECT pg_temp.refuses('unsafe storage path', $$INSERT INTO ops.files (storage_key,media_type,bytes,sha256,category,uploaded_by) VALUES ('../etc/passwd','image/jpeg',10,sha256('x'),'BEFORE',pg_temp.u(1))$$, 'check');
INSERT INTO ops.intervention_evidence (intervention_id,stage,file_id) VALUES (pg_temp.u(81),'BEFORE',pg_temp.u(101));
SELECT pg_temp.refuses('identical before and after image', $$INSERT INTO ops.intervention_evidence (intervention_id,stage,file_id) VALUES (pg_temp.u(81),'AFTER',pg_temp.u(103))$$, 'evidence_same_image');

INSERT INTO ops.work_orders (ref,activity,origin,op_type,title,point_id,priority) VALUES ('O1','cleanliness','report','cleanup','t',pg_temp.u(51),'high');
SELECT pg_temp.refuses('duplicate open work order', $$INSERT INTO ops.work_orders (ref,activity,origin,op_type,title,point_id,priority) VALUES ('O2','cleanliness','report','cleanup','t',pg_temp.u(51),'high')$$, 'order_duplicate_open');
SELECT pg_temp.refuses('work order skipping steps', $$UPDATE ops.work_orders SET status='CLOSED'$$, 'INVALID_TRANSITION');
SELECT pg_temp.refuses('deleting a map record without announcing it', $$DELETE FROM ops.collection_points WHERE id=pg_temp.u(51)$$, 'DELETE_FORBIDDEN');
SELECT set_config('ops.delete', pg_temp.u(51)::text, false);
SELECT pg_temp.refuses('deleting a point used by a tour or an operation', $$DELETE FROM ops.collection_points WHERE id=pg_temp.u(51)$$, 'foreign key|fkey');
INSERT INTO ops.map_assets (id,code,name_ar,commune_id,geom,source) VALUES (pg_temp.u(97),'A1','x','khenchela',ST_SetSRID(ST_Point(7.1,35.4),4326),'t');
UPDATE ops.map_assets SET geom=ST_SetSRID(ST_Point(7.2,35.4),4326) WHERE id=pg_temp.u(97);
SELECT pg_temp.ok('the earlier position is kept', (SELECT ST_X(geom) = 7.1 FROM ops.geometry_history WHERE record_id=pg_temp.u(97)));
SELECT set_config('ops.delete', pg_temp.u(97)::text, false); DELETE FROM ops.map_assets WHERE id=pg_temp.u(97);
SELECT pg_temp.ok('a deleted record stays whole in the journal', (SELECT changes->'record'->'from'->>'code' = 'A1' AND changes->'record'->'from'->>'geom' LIKE 'POINT%' FROM audit.log WHERE action='delete' AND entity='map_assets'));
SELECT set_config('ops.delete', '', false);
SELECT pg_temp.refuses('archive without a reason', $$UPDATE ops.collection_points SET archived_at=now() WHERE id=pg_temp.u(51)$$, 'REASON_REQUIRED');
SELECT pg_temp.refuses('container in service neither delivered nor surveyed', $$INSERT INTO ops.containers (type,capacity_l,material,commune_id,geom,location_source,status) VALUES ('other',100,'other','babar',ST_SetSRID(ST_Point(7,35),4326),'MANUAL','ACTIVE')$$, 'container_in_service_is_proven');
SELECT pg_temp.refuses('licence declared without its reference', $$UPDATE ops.map_providers SET licence_confirmed=true$$, 'provider_licence');
SELECT pg_temp.refuses('deleting an operation', $$DELETE FROM ops.interventions$$, 'DELETE_FORBIDDEN');
INSERT INTO audit.log (username,action,entity,entity_id) VALUES ('one','test','x','1');
SELECT pg_temp.refuses('rewriting the audit journal', $$UPDATE audit.log SET username='two'$$, 'AUDIT_IMMUTABLE');
SELECT pg_temp.refuses('emptying the audit journal', $$TRUNCATE audit.log$$, 'AUDIT_IMMUTABLE');
INSERT INTO ops.tracking_sessions (id,ref,employee_id,user_id,vehicle_id,tour_id,started_at,notice_accepted_at) SELECT pg_temp.u(200),'SUV-1',(SELECT id FROM ops.employees ORDER BY id LIMIT 1),pg_temp.u(1),(SELECT id FROM ops.vehicles ORDER BY id LIMIT 1),(SELECT id FROM ops.collection_tours ORDER BY id LIMIT 1),now(),now();
INSERT INTO ops.tracking_points (session_id,seq,geom,recorded_at) VALUES (pg_temp.u(200),1,ST_SetSRID(ST_Point(7.1,35.4),4326),now());
SELECT pg_temp.refuses('the same tracking point twice', $$INSERT INTO ops.tracking_points (session_id,seq,geom,recorded_at) VALUES (pg_temp.u(200),1,ST_SetSRID(ST_Point(7.2,35.4),4326),now())$$, 'tracking_points_pkey');
SELECT pg_temp.refuses('changing a recorded position', $$UPDATE ops.tracking_points SET recorded_at=now()$$, 'TRACK_IMMUTABLE');
SELECT pg_temp.refuses('deleting a recorded position', $$DELETE FROM ops.tracking_points$$, 'TRACK_IMMUTABLE');
SELECT pg_temp.refuses('two active sessions for one employee', $$INSERT INTO ops.tracking_sessions (id,ref,employee_id,user_id,vehicle_id,tour_id,started_at,notice_accepted_at) SELECT pg_temp.u(201),'SUV-2',employee_id,user_id,vehicle_id,tour_id,now(),now() FROM ops.tracking_sessions$$, 'tracking_(employee|vehicle)_active');
SELECT pg_temp.refuses('a phone presented as a vehicle device', $$INSERT INTO ops.tracking_points (session_id,seq,geom,recorded_at,source) VALUES (pg_temp.u(200),2,ST_SetSRID(ST_Point(7.1,35.4),4326),now(),'GPS_DEVICE')$$, 'check');
SELECT pg_temp.refuses('closing by the office without a reason', $$UPDATE ops.tracking_sessions SET status='ENDED', ended_at=now(), end_reason='OFFICE', closed_by=pg_temp.u(1)$$, 'check');
INSERT INTO ops.tracking_access (user_id,kind) VALUES (pg_temp.u(1),'LIVE');
SELECT pg_temp.refuses('erasing the list of consultations', $$DELETE FROM ops.tracking_access$$, 'TRACK_IMMUTABLE');
SELECT pg_temp.refuses('official without a reference', $$INSERT INTO ops.feature_quality (layer,record_id,status,set_by) VALUES ('streets',pg_temp.u(300),'VERIFIED_OFFICIAL',pg_temp.u(1))$$, 'quality_reference');
SELECT pg_temp.refuses('unknown reliability', $$INSERT INTO ops.feature_quality (layer,record_id,status) VALUES ('streets',pg_temp.u(300),'SURE')$$, 'check');
INSERT INTO ops.map_assets (id,code,name_ar,type,commune_id,geom,source) VALUES (pg_temp.u(301),'A9','x','mosque','khenchela',ST_SetSRID(ST_Point(7.1,35.4),4326),'t'); INSERT INTO ops.feature_quality (layer,record_id,status,reference,set_by) VALUES ('assets',pg_temp.u(301),'VERIFIED_OFFICIAL','ref',pg_temp.u(1)); UPDATE ops.map_assets SET geom=ST_SetSRID(ST_Point(7.2,35.4),4326) WHERE id=pg_temp.u(301);
SELECT pg_temp.ok('a moved record is no longer official', (SELECT status='PRELIMINARY' FROM ops.feature_quality WHERE record_id=pg_temp.u(301)));
SELECT pg_temp.refuses('a reference map without control points', $$INSERT INTO ops.reference_maps (name,file_id,extent,source,method,source_crs,control_points,rmse_m,max_error_m) VALUES ('m',pg_temp.u(101),ST_MakeEnvelope(6,34,7,35,4326),'s','m','EPSG:32632','[]',1,2)$$, 'check');
ROLLBACK;
