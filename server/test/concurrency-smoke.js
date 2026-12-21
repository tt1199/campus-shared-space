// 并发专项冒烟测试：同一场地多人同时抢同一时段 / 重叠时段
//
// 前置条件：
//   1. 后端已启动，API_BASE 指向它（默认 http://127.0.0.1:3000）
//   2. 连接的是测试库（库名包含 test 或 tmp）；脚本会创建并清理专用测试用户/场地
//   3. 云数据库需在环境中设置 DB_SSL、DB_SSL_CA（与业务服务一致）
//
// 运行示例（测试库）：
//   # 终端 A：以测试库启动后端
//   DB_NAME=zhiyue_test_tmp npm start
//   # 终端 B：运行并发测试
//   DB_NAME=zhiyue_test_tmp API_BASE=http://127.0.0.1:3000 npm run test:concurrency
//
// 说明：TiDB 悲观事务默认 RR 隔离级别下，普通 SELECT 是事务开始快照的读；
//      若冲突检查只做普通 SELECT，即使场地行已经加锁，等锁结束后仍可能看不到
//      刚刚提交的预约，导致并发重复插入。本测试用于持续验证这一边界。

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');

const BASE = process.env.API_BASE || 'http://127.0.0.1:3000';
const DB_NAME = process.env.DB_NAME || '';
const N = Number(process.env.CONCURRENCY_N || 50);

if (!/test|tmp/i.test(DB_NAME)) {
  console.error('拒绝运行：DB_NAME 必须是测试库（库名包含 test 或 tmp），当前为：' + (DB_NAME || '(空)'));
  process.exit(1);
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

  try {
    await cleanup(conn);
    const [u] = await conn.query(
      "INSERT INTO users (student_no, name, phone, role, credit_score, no_show_count) VALUES ('CONC001', '并发测试学生', '13800000099', 'student', 100, 0)"
    );
    userId = u.insertId;
    const [v] = await conn.query(
      "INSERT INTO venues (name, location, description, capacity, open_time, close_time, status) VALUES ('并发测试场地', '测试楼 101', '并发测试专用', 10, '08:00:00', '22:00:00', 'available')"
    );
    venueId = v.insertId;

    const date = localDate(1);
    const results = [];

    // 场景一：N 个并发请求抢同一个 40 分钟时段
    results.push(await runScenario(conn, {
      name: 'same-slot',
      date,
      label: `${date} 09:00-09:40`,
      requests: Array.from({ length: N }, () => ({ start: '09:00:00', end: '09:40:00' }))
    }, userId, venueId));

    // 场景二：40 个并发请求抢两个互相重叠的时段（14:00-14:40 与 14:20-15:00）
    results.push(await runScenario(conn, {
      name: 'overlap',
      date,
      label: `${date} 14:00-14:40 / 14:20-15:00`,
      requests: Array.from({ length: 40 }, (_, i) => (i % 2 === 0
        ? { start: '14:00:00', end: '14:40:00' }
        : { start: '14:20:00', end: '15:00:00' }))
    }, userId, venueId));

    const failed = results.filter((r) => !r.ok);
    if (failed.length > 0) {
      console.error('\n汇总：并发测试未通过');
      process.exitCode = 1;
    } else {
      console.log('\n汇总：并发测试通过（同一时段与重叠时段都只成功 1 单）');
    }
  } finally {
    await cleanup(conn);
    await conn.end();
  }
}

async function runScenario(conn, scenario, userId, venueId) {
  const started = Date.now();
  const results = await Promise.all(scenario.requests.map(async (slot) => {
    const payload = { userId, venueId, startTime: `${scenario.date} ${slot.start}`, endTime: `${scenario.date} ${slot.end}`, people: 1 };
    const t0 = Date.now();
    try {
      const res = await fetch(`${BASE}/api/reservations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const json = await res.json().catch(() => ({}));
      return { status: res.status, message: json.message || '', ms: Date.now() - t0 };
    } catch (e) {
      return { status: 0, message: e.message, ms: Date.now() - t0 };
    }
  }));
  const totalMs = Date.now() - started;

  const byStatus = {};
  const messages = new Set();
  for (const r of results) {
    byStatus[r.status] = (byStatus[r.status] || 0) + 1;
    if (r.message) messages.add(`${r.status}: ${r.message}`);
  }
  const [[countRow]] = await conn.query(
    "SELECT COUNT(*) AS n FROM reservations WHERE venue_id = ? AND status IN ('pending','confirmed','checked_in')",
    [venueId]
  );
  const success = byStatus[201] || 0;
  const conflict = byStatus[409] || 0;
  const latencies = results.map((r) => r.ms).sort((a, b) => a - b);
  const sum = latencies.reduce((a, b) => a + b, 0);

  console.log(`\n[${scenario.name}] ${scenario.label}，并发=${scenario.requests.length}`);
  console.log(`  状态分布：${JSON.stringify(byStatus)}`);
  console.log(`  占用该场地的预约行数：${countRow.n}`);
  console.log(`  延迟：min=${latencies[0]}ms avg=${(sum / latencies.length).toFixed(1)}ms p95=${latencies[Math.floor(latencies.length * 0.95)]}ms max=${latencies[latencies.length - 1]}ms 总耗时=${totalMs}ms`);
  for (const m of [...messages].sort()) console.log(`  ${m}`);

  // 清掉本场景创建的预约，避免影响下一个场景
  await conn.query('DELETE FROM reservations WHERE venue_id = ?', [venueId]);

  return {
    name: scenario.name,
    success,
    conflict,
    rows: Number(countRow.n),
    ok: success === 1 && conflict === scenario.requests.length - 1 && Number(countRow.n) === 1
  };
}

async function cleanup(conn) {
  await conn.query("DELETE FROM appeals WHERE user_id IN (SELECT id FROM users WHERE student_no='CONC001')");
  await conn.query("DELETE FROM check_ins WHERE reservation_id IN (SELECT id FROM reservations WHERE user_id IN (SELECT id FROM users WHERE student_no='CONC001'))");
  await conn.query("DELETE FROM reservations WHERE user_id IN (SELECT id FROM users WHERE student_no='CONC001') OR venue_id IN (SELECT id FROM venues WHERE name='并发测试场地')");
  await conn.query("DELETE FROM venues WHERE name='并发测试场地'");
  await conn.query("DELETE FROM users WHERE student_no='CONC001'");
}

main().catch((error) => {
  console.error('并发测试失败：', error.message);
  process.exit(1);
});
