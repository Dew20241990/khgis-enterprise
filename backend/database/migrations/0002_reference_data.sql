-- Reference data: administrative structure, roles and permissions. Contains no user, password, boundary, coordinate or operational record.
INSERT INTO geo.dairas (id, name_ar, name_fr) VALUES
 ('D-KHENCHELA', 'خنشلة', 'Khenchela'),
 ('D-AIN-TOUILA', 'عين الطويلة', 'Aïn Touila'),
 ('D-BABAR', 'بابار', 'Babar'),
 ('D-BOUHMAMA', 'بوحمامة', 'Bouhmama'),
 ('D-CHECHAR', 'ششار', 'Chechar'),
 ('D-EL-HAMMA', 'الحامة', 'El Hamma'),
 ('D-KAIS', 'قايس', 'Kaïs'),
 ('D-OULED-RECHACHE', 'أولاد رشاش', 'Ouled Rechache');
INSERT INTO geo.communes (id, daira_id, name_ar, name_fr, membership_source) VALUES
 ('khenchela', 'D-KHENCHELA', 'خنشلة', 'Khenchela', 'Published district lists; to be confirmed against Décret exécutif 91-306'),
 ('ain-touila', 'D-AIN-TOUILA', 'عين الطويلة', 'Aïn Touila', 'Published district lists; to be confirmed against Décret exécutif 91-306'),
 ('mtoussa', 'D-AIN-TOUILA', 'متوسة', 'M''Toussa', 'Published district lists; to be confirmed against Décret exécutif 91-306'),
 ('babar', 'D-BABAR', 'بابار', 'Babar', 'Published district lists; to be confirmed against Décret exécutif 91-306'),
 ('bouhmama', 'D-BOUHMAMA', 'بوحمامة', 'Bouhmama', 'Published district lists; to be confirmed against Décret exécutif 91-306'),
 ('chelia', 'D-BOUHMAMA', 'شلية', 'Chélia', 'Published district lists; to be confirmed against Décret exécutif 91-306'),
 ('msara', 'D-BOUHMAMA', 'أمصارة', 'M''Sara', 'Published district lists; to be confirmed against Décret exécutif 91-306'),
 ('yabous', 'D-BOUHMAMA', 'يابوس', 'Yabous', 'Published district lists; to be confirmed against Décret exécutif 91-306'),
 ('chechar', 'D-CHECHAR', 'ششار', 'Chechar', 'Published district lists; to be confirmed against Décret exécutif 91-306'),
 ('djellal', 'D-CHECHAR', 'جلال', 'Djellal', 'Published district lists; to be confirmed against Décret exécutif 91-306'),
 ('el-oueldja', 'D-CHECHAR', 'الولجة', 'El Oueldja', 'Published district lists; to be confirmed against Décret exécutif 91-306'),
 ('khirane', 'D-CHECHAR', 'خيران', 'Khirane', 'Published district lists; to be confirmed against Décret exécutif 91-306'),
 ('el-hamma', 'D-EL-HAMMA', 'الحامة', 'El Hamma', 'Published district lists; to be confirmed against Décret exécutif 91-306'),
 ('baghai', 'D-EL-HAMMA', 'بغاي', 'Baghaï', 'Published district lists; to be confirmed against Décret exécutif 91-306'),
 ('ensigha', 'D-EL-HAMMA', 'انسيغة', 'Ensigha', 'Published district lists; to be confirmed against Décret exécutif 91-306'),
 ('tamza', 'D-EL-HAMMA', 'تامزة', 'Tamza', 'Published district lists; to be confirmed against Décret exécutif 91-306'),
 ('kais', 'D-KAIS', 'قايس', 'Kaïs', 'Published district lists; to be confirmed against Décret exécutif 91-306'),
 ('remila', 'D-KAIS', 'الرميلة', 'Remila', 'Published district lists; to be confirmed against Décret exécutif 91-306'),
 ('taouzient', 'D-KAIS', 'تاوزيانت', 'Taouzianat', 'Published district lists; to be confirmed against Décret exécutif 91-306'),
 ('ouled-rechache', 'D-OULED-RECHACHE', 'أولاد رشاش', 'Ouled Rechache', 'Published district lists; to be confirmed against Décret exécutif 91-306'),
 ('el-mahmal', 'D-OULED-RECHACHE', 'المحمل', 'El Mahmal', 'Published district lists; to be confirmed against Décret exécutif 91-306');
INSERT INTO auth.roles (code, name_ar, name_fr, name_en) VALUES
 ('SYSTEM_ADMIN', 'مدير النظام', 'Administrateur système', 'System administrator'),
 ('GENERAL_MANAGER', 'المدير العام', 'Directeur général', 'General manager'),
 ('DEPARTMENT_MANAGER', 'رئيس مصلحة', 'Chef de service', 'Department manager'),
 ('GIS_ADMIN', 'مدير النظام الجغرافي', 'Administrateur SIG', 'GIS administrator'),
 ('OPERATIONS_SUPERVISOR', 'مشرف العمليات', 'Superviseur des opérations', 'Operations supervisor'),
 ('TEAM_LEADER', 'رئيس فرقة', 'Chef d''équipe', 'Team leader'),
 ('FIELD_WORKER', 'عون ميداني', 'Agent de terrain', 'Field worker'),
 ('DRIVER', 'سائق', 'Chauffeur', 'Driver'),
 ('MAINTENANCE_OFFICER', 'مسؤول الصيانة', 'Responsable maintenance', 'Maintenance officer'),
 ('AUDITOR', 'مدقق', 'Auditeur', 'Auditor');
INSERT INTO auth.permissions (code) VALUES ('ops.view'), ('report.view'), ('audit.view'), ('user.manage'), ('geo.import'), ('sector.manage'), ('team.manage'), ('assignment.manage'), ('point.manage'), ('container.manage'), ('container.deploy'), ('asset.manage'), ('tour.manage'), ('tour.operate'), ('waste.record'), ('field.submit'), ('field.verify'), ('order.report'), ('order.manage'), ('order.execute'), ('order.verify'), ('fleet.manage'), ('gps.manage'), ('data.admin');
INSERT INTO auth.role_permissions (role_code, permission_code)
 SELECT r, unnest(p) FROM (VALUES
  ('SYSTEM_ADMIN', ARRAY['ops.view', 'report.view', 'audit.view', 'user.manage', 'geo.import', 'sector.manage', 'team.manage', 'assignment.manage', 'point.manage', 'container.manage', 'container.deploy', 'asset.manage', 'tour.manage', 'tour.operate', 'waste.record', 'field.submit', 'field.verify', 'order.report', 'order.manage', 'order.execute', 'order.verify', 'fleet.manage', 'gps.manage', 'data.admin']),
  ('GENERAL_MANAGER', ARRAY['ops.view', 'report.view', 'audit.view', 'order.report', 'order.verify', 'field.verify', 'tour.manage']),
  ('DEPARTMENT_MANAGER', ARRAY['ops.view', 'report.view', 'team.manage', 'assignment.manage', 'point.manage', 'container.manage', 'container.deploy', 'asset.manage', 'tour.manage', 'tour.operate', 'waste.record', 'order.report', 'order.manage', 'fleet.manage']),
  ('GIS_ADMIN', ARRAY['ops.view', 'report.view', 'audit.view', 'geo.import', 'sector.manage', 'point.manage', 'asset.manage', 'container.deploy', 'order.report']),
  ('OPERATIONS_SUPERVISOR', ARRAY['ops.view', 'report.view', 'point.manage', 'container.deploy', 'tour.operate', 'waste.record', 'field.submit', 'field.verify', 'order.report', 'order.execute', 'order.verify']),
  ('TEAM_LEADER', ARRAY['ops.view', 'tour.operate', 'waste.record', 'field.submit', 'order.report', 'order.execute', 'container.deploy']),
  ('FIELD_WORKER', ARRAY['ops.view', 'field.submit', 'order.report', 'order.execute']),
  ('DRIVER', ARRAY['ops.view', 'tour.operate', 'waste.record', 'field.submit', 'order.report']),
  ('MAINTENANCE_OFFICER', ARRAY['ops.view', 'report.view', 'fleet.manage', 'gps.manage', 'field.submit', 'order.report', 'order.manage', 'order.execute']),
  ('AUDITOR', ARRAY['ops.view', 'report.view', 'audit.view'])
 ) AS x(r, p);
