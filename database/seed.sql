-- 智约 · 演示数据（可选）
--
-- 用途：给评审/演示准备一组可复现的账号、场地与预约记录。
-- 特征：所有时间用 NOW() 相对计算，任何时间导入都能得到"近几天"的数据，
--       因此统计接口、我的预约、签到页一打开就有内容。
--
-- 执行：mysql -u root -p zhiyue < database/seed.sql
-- 注意：可能与已有数据主键冲突，脚本使用 INSERT IGNORE，重复执行安全。

USE zhiyue;

-- ---------------- 用户 ----------------
INSERT IGNORE INTO users (id, student_no, name, phone, role, credit_score, no_show_count)
VALUES
  (1, 'TEST001',  '测试学生',       '13800000001', 'student',       100, 0),
  (2, 'ADMIN001', '测试学院管理员', '13800000002', 'college_admin', 100, 0),
  (3, 'TEST003',  '申诉测试学生',   '13800000003', 'student',       100, 0);

-- ---------------- 场地 ----------------
INSERT IGNORE INTO venues (id, name, location, description, capacity, open_time, close_time, status)
VALUES
  (1, '第一教学楼自习室',     '第一教学楼 201 室', '安静自习空间，适合个人学习', 20, '08:00:00', '22:00:00', 'available'),
  (2, '图书馆讨论室 A',       '图书馆三楼 A 区',   '小组讨论和学习交流空间',      8, '08:00:00', '21:00:00', 'available'),
  (3, '图书馆讨论室 B',       '图书馆三楼 B 区',   '适合多人协作学习',            6, '08:00:00', '21:00:00', 'available'),
  (4, '大学生活动中心会议室', '大学生活动中心 302 室', '适合社团会议和项目讨论',  15, '09:00:00', '21:00:00', 'available'),
  (5, '创新实验室',           '实验楼 405 室',     '适合创新实践和团队项目',     10, '08:00:00', '20:00:00', 'available');

-- ---------------- 预约 ----------------
-- 1 条已完成签到
INSERT IGNORE INTO reservations
  (id, reservation_no, user_id, venue_id, start_time, end_time, people, status)
VALUES
  (1, 'ZYDEMO0001', 1, 2,
   DATE_FORMAT(DATE_SUB(NOW(), INTERVAL 2 DAY), '%Y-%m-%d 10:00:00'),
   DATE_FORMAT(DATE_SUB(NOW(), INTERVAL 2 DAY), '%Y-%m-%d 11:00:00'),
   3, 'checked_in');

INSERT IGNORE INTO check_ins (reservation_id, check_in_time, check_in_method, result)
VALUES (1, DATE_FORMAT(DATE_SUB(NOW(), INTERVAL 2 DAY), '%Y-%m-%d 09:55:00'), 'manual', 'success');

-- 1 条爽约（用于演示停权规则与信用分扣减）
INSERT IGNORE INTO reservations
  (id, reservation_no, user_id, venue_id, start_time, end_time, people, status)
VALUES
  (2, 'ZYDEMO0002', 1, 1,
   DATE_FORMAT(DATE_SUB(NOW(), INTERVAL 1 DAY), '%Y-%m-%d 14:00:00'),
   DATE_FORMAT(DATE_SUB(NOW(), INTERVAL 1 DAY), '%Y-%m-%d 15:00:00'),
   2, 'no_show');

-- 1 条已取消（可提交"取消申诉"）
INSERT IGNORE INTO reservations
  (id, reservation_no, user_id, venue_id, start_time, end_time, people, status, cancel_reason)
VALUES
  (3, 'ZYDEMO0003', 1, 5,
   DATE_FORMAT(DATE_ADD(NOW(), INTERVAL 1 DAY), '%Y-%m-%d 09:00:00'),
   DATE_FORMAT(DATE_ADD(NOW(), INTERVAL 1 DAY), '%Y-%m-%d 09:40:00'),
   4, 'cancelled', '用户主动取消');

-- 1 条待使用（可演示取消预约）
INSERT IGNORE INTO reservations
  (id, reservation_no, user_id, venue_id, start_time, end_time, people, status)
VALUES
  (4, 'ZYDEMO0004', 1, 3,
   DATE_FORMAT(DATE_ADD(NOW(), INTERVAL 1 DAY), '%Y-%m-%d 14:00:00'),
   DATE_FORMAT(DATE_ADD(NOW(), INTERVAL 1 DAY), '%Y-%m-%d 16:00:00'),
   4, 'confirmed');

-- 说明：计划内签到演示需要"开始前 15 分钟 ~ 结束时间"之间的预约，
-- 如需现场演示签到，执行：
--   INSERT INTO reservations (reservation_no, user_id, venue_id, start_time, end_time, people, status)
--   VALUES (CONCAT('ZYQR', UNIX_TIMESTAMP()), 1, 2, NOW() + INTERVAL 5 MINUTE, NOW() + INTERVAL 45 MINUTE, 2, 'confirmed');
-- 然后在「我的预约」点该条「去签到」。
