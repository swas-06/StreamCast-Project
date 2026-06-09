-- Wipe and seed schedule_database + usage_database (5 records each).

SET FOREIGN_KEY_CHECKS = 0;

USE schedule_database;
DELETE FROM schedule_conflict;
DELETE FROM schedules;
ALTER TABLE schedule_conflict AUTO_INCREMENT = 1;
ALTER TABLE schedules         AUTO_INCREMENT = 1;
INSERT INTO schedules
  (title_id, contract_id, platform, start_date_time, end_date_time, window_type, status)
VALUES
  (1, 1, 'OTT',    '2026-06-01 18:00:00', '2026-06-01 20:00:00', 'PREMIERE',    'ACTIVE'),
  (2, 2, 'TV',     '2026-06-02 21:00:00', '2026-06-02 22:30:00', 'REPEAT',      'ACTIVE'),
  (3, 3, 'MOBILE', '2026-06-05 19:00:00', '2026-06-05 21:00:00', 'OTT',         'ACTIVE'),
  (4, 4, 'OTT',    '2026-06-10 17:30:00', '2026-06-10 19:30:00', 'SYNDICATION', 'ACTIVE'),
  (5, 5, 'TV',     '2026-06-15 20:00:00', '2026-06-15 22:00:00', 'PREMIERE',    'ACTIVE');

USE usage_database;
DELETE FROM usage_record;
ALTER TABLE usage_record AUTO_INCREMENT = 1;
INSERT INTO usage_record (title_id, platform, date, views, revenue) VALUES
  (1, 'OTT',    '2026-05-01', 152340, 4570.20),
  (2, 'TV',     '2026-05-05',  83210, 1985.50),
  (3, 'MOBILE', '2026-05-10',  45620,  912.40),
  (4, 'OTT',    '2026-05-15', 221890, 7256.75),
  (5, 'TV',     '2026-05-20',  98745, 2468.30);

SET FOREIGN_KEY_CHECKS = 1;
