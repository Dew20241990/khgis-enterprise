-- Fictitious records as they could exist before migration 0004.
INSERT INTO auth.users (id, username, display_name, password_hash) VALUES ('00000000-0000-0000-0000-000000000011','one','a','x'),('00000000-0000-0000-0000-000000000012','two','b','x');
INSERT INTO ops.employees (id,code,name_ar,function) VALUES ('00000000-0000-0000-0000-000000000001','E1','a','driver');
BEGIN; INSERT INTO ops.teams (id,code,name_ar,activity,leader_id) VALUES ('00000000-0000-0000-0000-000000000002','T1','t','cleanliness','00000000-0000-0000-0000-000000000001');
INSERT INTO ops.team_members (team_id,employee_id) VALUES ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001'); COMMIT;
INSERT INTO ops.sectors (id,code,name_ar,commune_id,geom,source) VALUES ('00000000-0000-0000-0000-000000000003','S1','s','khenchela',ST_Multi(ST_MakeEnvelope(7,35,7.01,35.01,4326)),'t');
INSERT INTO ops.vehicles (id,code,registration,type) VALUES ('00000000-0000-0000-0000-000000000004','V1','1','tipper');
INSERT INTO ops.collection_points (code,type,name_ar,commune_id,geom,location_source) VALUES ('P1','public_point','p','khenchela',ST_SetSRID(ST_Point(7.005,35.005),4326),'MANUAL');
INSERT INTO ops.lighting_assets (code,pole_type,lamp_tech,commune_id,geom,location_source) VALUES ('OU-NAD-EP-000001','steel','led','khenchela',ST_SetSRID(ST_Point(7.004,35.004),4326),'MANUAL');
INSERT INTO ops.green_spaces (code,name_ar,type,commune_id,geom) VALUES ('OU-NAD-EV-00001','g','garden','khenchela',ST_Multi(ST_MakeEnvelope(7.002,35.002,7.003,35.003,4326)));
INSERT INTO ops.collection_tours (id,ref,day,sector_id,sector_code,sector_version,planned_departure,status,vehicle_id,driver_id,team_id,leader_id)
SELECT ('00000000-0000-0000-0000-00000000002'||n)::uuid,'R'||n,'2026-01-01','00000000-0000-0000-0000-000000000003','S1',1,'06:00','ASSIGNED','00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001' FROM generate_series(1,2) n;
INSERT INTO ops.vehicle_positions (vehicle_id,geom,source,recorded_at,recorded_by) VALUES ('00000000-0000-0000-0000-000000000004',ST_SetSRID(ST_Point(7,35),4326),'MANUAL','2026-01-01 08:00+01','00000000-0000-0000-0000-000000000011');
INSERT INTO ops.weighbridge_records (id,ticket_ref,destination,gross_t,tare_t,weighed_at,created_by) VALUES ('00000000-0000-0000-0000-000000000095','BP-1','CET',14.52,9.1,'2026-01-01 10:00+01','00000000-0000-0000-0000-000000000011');
INSERT INTO ops.waste_records (tour_id,kind,weighbridge_id,destination,at,created_by) VALUES ('00000000-0000-0000-0000-000000000021','WEIGHBRIDGE','00000000-0000-0000-0000-000000000095','CET','2026-01-01 10:00+01','00000000-0000-0000-0000-000000000011');
INSERT INTO ops.waste_records (tour_id,kind,quantity,destination,at,created_by) VALUES ('00000000-0000-0000-0000-000000000022','ESTIMATED',3,'CET','2026-01-01 11:00+01','00000000-0000-0000-0000-000000000011');
