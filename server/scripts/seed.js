// 初始化演示数据（幂等）
//
// 满足作业要求：至少 3 个场地、5 个时段规则、10 条历史预约，
// 以及三个演示账号（学生 / 场地管理员 / 学院管理员，均带密码）。
//
// 运行：npm run seed
//
// 注意：演示密码写在 README 与部署文档里，正式环境请务必修改。

require('dotenv').config();
const pool = require('../src/config/db');
const { hashPassword } = require('../src/utils/auth');

const DEMO_PASSWORD = process.env.DEMO_PASSWORD || 'Zhiyue@2026';

const ACCOUNTS = [
  { studentNo: 'TEST001', name: '张小明', role: 'student', phone: '13800000001' },
  { studentNo: 'VENUE001', name: '李管理', role: 'venue_admin', phone: '13800000002' },
  { studentNo: 'ADMIN001', name: '王院务', role: 'college_admin', phone: '13800000003' }
];

const VENUES = [
  ['第一教学楼自习室', '第一教学楼 201 室', '安静自习空间，适合个人学习', 20, '08:00:00', '22:00:00'],
  ['图书馆讨论室 A', '图书馆三楼 A 区', '小组讨论和学习交流空间', 8, '08:00:00', '21:00:00'],
  ['图书馆讨论室 B', '图书馆三楼 B 区', '适合多人协作学习', 6, '08:00:00', '21:00:00'],
  ['大学生活动中心会议室', '大学生活动中心 302 室', '适合社团会议和项目讨论', 15, '09:00:00', '21:00:00'],
  ['创新实验室', '实验楼 405 室', '适合创新实践和团队项目', 10, '08:00:00', '20:00:00']
];

const SLOTS = [
  ['早间时段', '08:00', '10:00', 20, 120, '适合晨读与自习'],
  ['上午时段', '10:00', '12:00', 20, 120, '课程间隙讨论'],
  ['午间时段', '12:00', '14:00', 20, 120, '午休时段，需保持安静'],
  ['下午时段', '14:00', '18:00', 20, 180, '主要使用时段'],
  ['晚间时段', '18:00', '21:00', 20, 180, '社团活动与项目讨论']
];

const STATUS_CYCLE = ['completed', 'checked_in', 'cancelled', 'no_show', 'confirmed'];

// 本地日期（不用 toISOString，避免 UTC 与本地日期相差一天）
function localDate(offsetDays) {
  const d = new Date(Date.now() - offsetDays * 86400000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

async function seedAccounts(connection) {
  for (const account of ACCOUNTS) {
    const hash = hashPassword(DEMO_PASSWORD);

    await connection.query(
      `INSERT INTO users (student_no, name, phone, role, password_hash)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         name = VALUES(name),
         phone = VALUES(phone),
         role = VALUES(role),
         password_hash = VALUES(password_hash)`,
      [account.studentNo, account.name, account.phone, account.role, hash]
    );

    console.log(`[ok]   账号 ${account.studentNo}（${account.role}）密码 ${DEMO_PASSWORD}`);
  }
}

async function seedVenues(connection) {
  const [rows] = await connection.query('SELECT COUNT(*) AS total FROM venues');

  if (Number(rows[0].total) >= VENUES.length) {
    console.log(`[skip] 场地已有 ${rows[0].total} 个，跳过`);
    return;
  }

  for (const venue of VENUES) {
    await connection.query(
      `INSERT INTO venues (name, location, description, capacity, open_time, close_time, status)
       VALUES (?, ?, ?, ?, ?, ?, 'available')`,
      venue
    );
  }

  console.log(`[ok]   已插入 ${VENUES.length} 个场地`);
}

async function seedSlots(connection) {
  const [rows] = await connection.query('SELECT COUNT(*) AS total FROM time_slot_rules');

  if (Number(rows[0].total) > 0) {
    console.log(`[skip] 时段规则已有 ${rows[0].total} 条，跳过`);
    return;
  }

  for (const slot of SLOTS) {
    await connection.query(
      `INSERT INTO time_slot_rules (name, start_time, end_time, min_duration, max_duration, note)
       VALUES (?, ?, ?, ?, ?, ?)`,
      slot
    );
  }

  console.log(`[ok]   已插入 ${SLOTS.length} 条时段规则`);
}

async function seedReservations(connection) {
  const [rows] = await connection.query('SELECT COUNT(*) AS total FROM reservations');
  const existing = Number(rows[0].total);

  if (existing >= 10) {
    console.log(`[skip] 预约已有 ${existing} 条，跳过`);
    return;
  }

  const need = 10 - existing;
  const [users] = await connection.query("SELECT id FROM users WHERE role = 'student' ORDER BY id ASC LIMIT 1");
  const [venues] = await connection.query('SELECT id FROM venues ORDER BY id ASC');
  const studentId = users[0].id;

  for (let i = 0; i < need; i++) {
    const venueId = venues[i % venues.length].id;
    const daysAgo = (i % 9) + 1;
    const startHour = 9 + (i % 8);
    const status = STATUS_CYCLE[i % STATUS_CYCLE.length];
    const people = 1 + (i % 6);

    // 使用时间函数，保证任何时间导入都是"近几天"的数据
    await connection.query(
      `INSERT INTO reservations
         (reservation_no, user_id, venue_id, start_time, end_time, people, status, cancel_reason)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        `ZYSEED${String(i + 1).padStart(4, '0')}`,
        studentId,
        venueId,
        `${localDate(daysAgo)} ${String(startHour).padStart(2, '0')}:00:00`,
        `${localDate(daysAgo)} ${String(startHour + 1).padStart(2, '0')}:00:00`,
        people,
        status,
        status === 'cancelled' ? '临时有事' : null
      ]
    );
  }

  console.log(`[ok]   已插入 ${need} 条历史预约`);
}

async function main() {
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    await seedAccounts(connection);
    await seedVenues(connection);
    await seedSlots(connection);
    await seedReservations(connection);

    await connection.commit();

    const [[summary]] = await connection.query(`
      SELECT
        (SELECT COUNT(*) FROM users)            AS users,
        (SELECT COUNT(*) FROM venues)           AS venues,
        (SELECT COUNT(*) FROM time_slot_rules)  AS slots,
        (SELECT COUNT(*) FROM reservations)     AS reservations
    `);

    console.log('\n初始化完成：', JSON.stringify(summary));
  } catch (error) {
    await connection.rollback();
    console.error('初始化失败：', error.message);
    process.exitCode = 1;
  } finally {
    connection.release();
    await pool.end();
  }
}

main();
