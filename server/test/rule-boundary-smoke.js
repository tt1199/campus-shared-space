// 规则边界专项测试：7 天内第 2 次爽约 → 停权 7 天；爽约申诉通过 → 信用分 +5 并解除停权
//
// 前置条件：
//   1. 后端已启动，API_BASE 指向它（默认 http://127.0.0.1:3000）
//   2. 连接的是测试库（库名包含 test 或 tmp）；脚本会创建并清理专用测试场地/用户
//   3. 云数据库需在环境中设置 DB_SSL、DB_SSL_CA
//
// 运行示例（测试库）：
//   DB_NAME=zhiyue_test_tmp npm start        # 终端 A
//   DB_NAME=zhiyue_test_tmp API_BASE=http://127.0.0.1:3000 npm run test:boundaries
//
// 说明：本脚本不计入 npm test 的 60 条顺序断言；它专门验证“停权阈值”和“申诉通过回补信用分”
//      这两条与次数/金额有关的规则，并会在结束时清理全部测试数据。

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');

const BASE = process.env.API_BASE || 'http://127.0.0.1:3000';
const DB_NAME = process.env.DB_NAME || '';
const { processNoShowReservations } = require('../src/services/noShowService');

if (!/test|tmp/i.test(DB_NAME)) {
  console.error('拒绝运行：DB_NAME 必须是测试库（库名包含 test 或 tmp），当前为：' + (DB_NAME || '(空)'));
  process.exit(1);
}

let pass = 0;
let fail = 0;

function check(name, expected, actual) {
  const ok = expected === actual;
  if (ok) pass++; else fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  期望=${expected} 实际=${actual}`);
}

async function api(method, pathName, body) {
  const opt = { method, headers: {} };
  if (body !== undefined) {
    opt.headers['Content-Type'] = 'application/json';
    opt.body = JSON.stringify(body);
  }
  try {
    const res = await fetch(BASE + pathName, opt);
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch (e) { json = { raw: text.slice(0, 120) }; }
    return { status: res.status, json };
  } catch (e) {
    return { status: 0, json: { message: e.message } };
  }
}

function localDate(offsetDays) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

async function main() {
  const sslEnabled = String(process.env.DB_SSL || 'false').toLowerCase() === 'true';
  const caPath = path.resolve(__dirname, '..', process.env.DB_SSL_CA || 'certs/isrgrootx1.pem');
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: DB_NAME,
    ...(sslEnabled ? { ssl: { ca: fs.readFileSync(caPath, 'utf8'), rejectUnauthorized: true } } : {})
  });

  let userId = null;
  let venueId = null;
  const reservationIds = [];

  try {
    await cleanup(conn);

    const [u] = await conn.query(
      "INSERT INTO users (student_no, name, phone, role, credit_score, no_show_count) VALUES ('BOUND001', '边界测试学生', '13800000098', 'student', 100, 0)"
    );
    userId = u.insertId;
    const [v] = await conn.query(
      "INSERT INTO venues (name, location, description, capacity, open_time, close_time, status) VALUES ('边界测试场地', '测试楼 102', '规则边界测试专用', 10, '08:00:00', '22:00:00', 'available')"
    );
    venueId = v.insertId;

    // 专用场地、同一用户、两次历史爽约（用数据库 NOW() 作时间基准，避免 TiDB 与本机时区差）
    for (let i = 0; i < 2; i++) {
      const [r] = await conn.query(
        `INSERT INTO reservations (reservation_no, user_id, venue_id, start_time, end_time, people, status)
         VALUES (?, ?, ?, DATE_SUB(NOW(), INTERVAL 20 MINUTE), DATE_ADD(NOW(), INTERVAL 40 MINUTE), 1, 'confirmed')`,
        ['ZYB' + Date.now() + i, userId, venueId]
      );
      reservationIds.push(r.insertId);
    }

    // 触发爽约处理
    await processNoShowReservations();

    const [[afterNoShow]] = await conn.query(
      'SELECT no_show_count, credit_score, suspended_until IS NOT NULL AND suspended_until > NOW() AS suspended FROM users WHERE id = ?',
      [userId]
    );
    const [statusRows] = await conn.query(
      "SELECT status FROM reservations WHERE id IN (?)",
      [reservationIds]
    );

    check('两次爽约后状态为 no_show', 2, statusRows.filter((x) => x.status === 'no_show').length);
    check('爽约次数累计到 2', 2, Number(afterNoShow.no_show_count));
    check('信用分从 100 扣到 90', 90, Number(afterNoShow.credit_score));
    check('7 天内 2 次爽约触发停权', 1, Number(afterNoShow.suspended));

    // 停权期间预约应返回 403
    const date = localDate(1);
    let r = await api('POST', '/api/reservations', {
      userId,
      venueId,
      startTime: `${date} 10:00:00`,
      endTime: `${date} 10:40:00`,
      people: 1
    });
    check('停权用户创建预约 -> 403', 403, r.status);

    // 提交一次爽约申诉并批准
    r = await api('POST', '/api/appeals', {
      reservationId: reservationIds[0],
      userId,
      appealType: 'no_show_appeal',
      reason: '边界测试：提供当天就医证明，申请撤销本次爽约'
    });
    check('提交爽约申诉 -> 201', 201, r.status);
    const appealId = r.json && r.json.data && r.json.data.appealId;

    r = await api('PUT', `/api/appeals/${appealId}/review`, {
      adminId: 2,
      decision: 'approved',
      adminRemark: '边界测试：材料属实，批准'
    });
    check('批准爽约申诉 -> 200', 200, r.status);

    const [[afterAppeal]] = await conn.query(
      'SELECT no_show_count, credit_score, suspended_until FROM users WHERE id = ?',
      [userId]
    );
    check('申诉通过后爽约次数减 1', 1, Number(afterAppeal.no_show_count));
    check('申诉通过后信用分从 90 回到 95', 95, Number(afterAppeal.credit_score));
    check('有效爽约不足 2 次，解除停权', null, afterAppeal.suspended_until);

  } finally {
    await cleanup(conn);
    await conn.end();
    console.log(`\n===== 规则边界专项汇总：通过 ${pass}，失败 ${fail} =====`);
    process.exit(fail > 0 ? 1 : 0);
  }
}

async function cleanup(conn) {
  await conn.query("DELETE FROM appeals WHERE user_id IN (SELECT id FROM users WHERE student_no='BOUND001')");
  await conn.query("DELETE FROM check_ins WHERE reservation_id IN (SELECT id FROM reservations WHERE user_id IN (SELECT id FROM users WHERE student_no='BOUND001'))");
  await conn.query("DELETE FROM reservations WHERE user_id IN (SELECT id FROM users WHERE student_no='BOUND001') OR venue_id IN (SELECT id FROM venues WHERE name='边界测试场地')");
  await conn.query("DELETE FROM venues WHERE name='边界测试场地'");
  await conn.query("DELETE FROM users WHERE student_no='BOUND001'");
}

main().catch((error) => {
  console.error('规则边界测试失败：', error.message);
  process.exit(1);
});
