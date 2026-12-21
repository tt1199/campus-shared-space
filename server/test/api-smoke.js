// 智约后端接口冒烟测试
//
// 用法：先启动后端（npm start），再执行 npm test
// 说明：脚本会真实读写数据库，并在结束时清理自己创建的预约/签到/申诉，
//      同时把测试用户的停权与信用分恢复为初始值。
//
// 覆盖：场地、查询、创建（含业务规则拒绝路径）、取消、签到、申诉、
//      用户信用分、统计、以及"爽约自动处理 + 信用分扣减"链路。

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const p = require('mysql2/promise');
const { processNoShowReservations } = require('../src/services/noShowService');

const BASE = process.env.API_BASE || 'http://127.0.0.1:3000';

// 云数据库（如 TiDB Cloud）要求 TLS；本地 MySQL 可保持 DB_SSL=false
const sslEnabled = String(process.env.DB_SSL || 'false').toLowerCase() === 'true';
const caPath = path.resolve(__dirname, '..', process.env.DB_SSL_CA || 'certs/isrgrootx1.pem');

const results = [];
let passCount = 0;
let failCount = 0;

const pad = (n) => String(n).padStart(2, '0');
const dstr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const today = new Date();
const tomorrow = new Date(today); tomorrow.setDate(tomorrow.getDate() + 1);
const yesterday = new Date(today); yesterday.setDate(yesterday.getDate() - 1);
const in4days = new Date(today); in4days.setDate(in4days.getDate() + 4);

const T = dstr(tomorrow);

async function api(method, path, body) {
  const opt = { method, headers: {} };
  if (body !== undefined) {
    opt.headers['Content-Type'] = 'application/json';
    opt.body = JSON.stringify(body);
  }

  const res = await fetch(BASE + path, opt);
  const text = await res.text();

  let json;
  try { json = JSON.parse(text); } catch (e) { json = { raw: text.slice(0, 120) }; }

  return { status: res.status, json };
}

function check(name, expected, actual, extra) {
  const ok = expected === actual;
  if (ok) passCount++; else failCount++;
  results.push({ ok, name, expected, actual });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  期望=${expected} 实际=${actual}${extra ? '  ' + extra : ''}`);
}

(async () => {
  const conn = await p.createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    ...(sslEnabled
      ? { ssl: { ca: fs.readFileSync(caPath, 'utf8'), rejectUnauthorized: true } }
      : {})
  });

  const created = [];
  let appealId = null;
  let idFix = null;

  try {
    // 测试前恢复测试用户初始状态，避免定时爽约任务/上一次测试留下的停权影响断言
    await conn.query(
      'UPDATE users SET suspended_until = NULL, no_show_count = 0, credit_score = 100 WHERE id IN (1, 3)'
    );

    // ---------------- 场地 ----------------
    let r = await api('GET', '/api/venues');
    check('GET /api/venues 场地列表', 200, r.status);
    check('场地数量为 5', 5, (r.json.data || []).length);

    // ---------------- 查询 ----------------
    r = await api('GET', '/api/reservations/user/1');
    check('GET 我的预约列表', 200, r.status);
    const first = (r.json.data || [])[0] || {};
    check('列表时间不含 T/Z', true, !String(first.start_time || '').includes('T'));

    r = await api('GET', '/api/reservations/user/abc');
    check('用户ID非法 -> 400', 400, r.status);

    // ---------------- 创建预约 ----------------
    const A = { userId: 1, venueId: 3, startTime: `${T} 10:00:00`, endTime: `${T} 10:40:00`, people: 3 };
    r = await api('POST', '/api/reservations', A);
    check('创建预约成功 -> 201', 201, r.status, r.json.message);
    const idA = r.json?.data?.id; if (idA) created.push(idA);
    check('创建返回时间不含 T/Z', true, !String(r.json?.data?.startTime || '').includes('T'));
    check('创建返回人数正确', 3, r.json?.data?.people);

    r = await api('GET', `/api/reservations/${idA}?userId=1`);
    check('查询单条详情 -> 200', 200, r.status);
    check('详情人数写入数据库', 3, r.json?.data?.people);

    r = await api('POST', '/api/reservations', A);
    check('同场地同时段重复 -> 409', 409, r.status, r.json.message);

    r = await api('POST', '/api/reservations', { ...A, startTime: `${T} 10:50:00`, endTime: `${T} 11:10:00` });
    check('间隔10分钟 -> 409', 409, r.status, r.json.message);

    const D = { ...A, startTime: `${T} 10:55:00`, endTime: `${T} 11:15:00` };
    r = await api('POST', '/api/reservations', D);
    check('间隔正好15分钟 -> 201', 201, r.status, r.json.message);
    const idD = r.json?.data?.id; if (idD) created.push(idD);

    r = await api('POST', '/api/reservations', { ...A, startTime: `${T} 12:00:00`, endTime: `${T} 12:25:00` });
    check('25分钟非20倍数 -> 400', 400, r.status, r.json.message);

    r = await api('POST', '/api/reservations', { ...A, startTime: `${T} 12:00:00`, endTime: `${T} 15:20:00` });
    check('200分钟超过3小时 -> 400', 400, r.status, r.json.message);

    r = await api('POST', '/api/reservations', { userId: 1, venueId: 5, startTime: `${T} 19:00:00`, endTime: `${T} 21:00:00` });
    check('超出场地开放时间 -> 400', 400, r.status, r.json.message);

    r = await api('POST', '/api/reservations', { ...A, startTime: `${dstr(yesterday)} 10:00:00`, endTime: `${dstr(yesterday)} 10:40:00` });
    check('预约过去时间 -> 400', 400, r.status, r.json.message);

    r = await api('POST', '/api/reservations', { ...A, startTime: `${dstr(in4days)} 10:00:00`, endTime: `${dstr(in4days)} 10:40:00` });
    check('超过3天 -> 400', 400, r.status, r.json.message);

    r = await api('POST', '/api/reservations', { userId: 1, venueId: 3, startTime: `${T} 16:00:00` });
    check('缺少参数 -> 400', 400, r.status, r.json.message);

    r = await api('POST', '/api/reservations', { ...A, startTime: 'abc', endTime: 'def' });
    check('时间格式非法 -> 400', 400, r.status, r.json.message);

    // ---------------- 人数与容量 ----------------
    r = await api('POST', '/api/reservations', { ...A, startTime: `${T} 13:00:00`, endTime: `${T} 13:20:00`, people: 7 });
    check('人数超过场地容量 -> 400', 400, r.status, r.json.message);

    r = await api('POST', '/api/reservations', { ...A, startTime: `${T} 13:00:00`, endTime: `${T} 13:20:00`, people: 0 });
    check('人数为0 -> 400', 400, r.status, r.json.message);

    r = await api('POST', '/api/reservations', { ...A, startTime: `${T} 13:00:00`, endTime: `${T} 13:20:00`, people: 101 });
    check('人数超过100 -> 400', 400, r.status, r.json.message);

    r = await api('POST', '/api/reservations', { ...A, startTime: `${T} 13:00:00`, endTime: `${T} 13:20:00`, people: 'abc' });
    check('人数非数字 -> 400', 400, r.status, r.json.message);

    // ---------------- 停权拦截 ----------------
    await conn.query('UPDATE users SET suspended_until = DATE_ADD(NOW(), INTERVAL 1 DAY) WHERE id = 3');
    r = await api('POST', '/api/reservations', { userId: 3, venueId: 3, startTime: `${T} 16:00:00`, endTime: `${T} 16:40:00` });
    check('停权用户预约 -> 403', 403, r.status, r.json.message);
    await conn.query('UPDATE users SET suspended_until = NULL WHERE id = 3');

    // ---------------- 取消 ----------------
    r = await api('DELETE', `/api/reservations/${idA}?userId=1`);
    check('取消预约 -> 200', 200, r.status, r.json.message);

    r = await api('DELETE', `/api/reservations/${idA}?userId=1`);
    check('重复取消 -> 400', 400, r.status, r.json.message);

    r = await api('DELETE', `/api/reservations/${idA}?userId=999`);
    check('越权取消 -> 403', 403, r.status, r.json.message);

    r = await api('DELETE', `/api/reservations/${idA}`);
    check('缺少userId -> 400', 400, r.status, r.json.message);

    r = await api('DELETE', '/api/reservations/999999?userId=1');
    check('预约不存在 -> 404', 404, r.status, r.json.message);

    // ---------------- 签到 ----------------
    const now = new Date();
    const fStart = new Date(now.getTime() + 5 * 60 * 1000);
    const fEnd = new Date(now.getTime() + 45 * 60 * 1000);
    const [ins] = await conn.query(
      `INSERT INTO reservations (reservation_no, user_id, venue_id, start_time, end_time, people, status)
       VALUES (?, 1, 2, ?, ?, 2, 'confirmed')`,
      ['ZYT' + Date.now(), fStart, fEnd]
    );
    idFix = ins.insertId;
    created.push(idFix);

    r = await api('POST', `/api/checkins/${idFix}`, { userId: 1, method: 'manual' });
    check('签到成功 -> 200', 200, r.status, r.json.message);
    check('签到返回时间不含 T/Z', true, !String(r.json?.data?.checkInTime || '').includes('T'));

    r = await api('POST', `/api/checkins/${idFix}`, { userId: 1, method: 'manual' });
    check('重复签到 -> 409', 409, r.status, r.json.message);

    r = await api('GET', `/api/checkins/${idFix}`);
    check('查询签到记录 -> 200', 200, r.status);
    check('签到时间不含 T/Z', true, !String((r.json.data || [])[0]?.check_in_time || '').includes('T'));

    r = await api('POST', `/api/checkins/${idFix}`, { userId: 999 });
    check('替他人签到 -> 403', 403, r.status, r.json.message);

    r = await api('POST', '/api/checkins/999999', { userId: 1 });
    check('签到不存在预约 -> 404', 404, r.status, r.json.message);

    r = await api('POST', `/api/checkins/${idD}`, { userId: 1 });
    check('未到签到时间 -> 400', 400, r.status, r.json.message);

    // ---------------- 申诉 ----------------
    r = await api('GET', '/api/appeals/user/1');
    check('查询我的申诉 -> 200', 200, r.status);
    check('申诉时间不含 T/Z', true, !String((r.json.data || [])[0]?.created_at || '').includes('T'));

    r = await api('GET', '/api/appeals/pending?adminId=2');
    check('管理员查待审申诉 -> 200', 200, r.status);

    r = await api('GET', '/api/appeals/pending?adminId=1');
    check('非管理员查待审 -> 403', 403, r.status, r.json.message);

    r = await api('POST', '/api/appeals', { reservationId: idA, userId: 1, appealType: 'cancel', reason: '冒烟测试：临时有事' });
    check('提交取消申诉 -> 201', 201, r.status, r.json.message);
    appealId = r.json?.data?.appealId;

    r = await api('POST', '/api/appeals', { reservationId: idA, userId: 1, appealType: 'cancel', reason: '重复提交' });
    check('重复待审申诉 -> 409', 409, r.status, r.json.message);

    r = await api('POST', '/api/appeals', { reservationId: idA, userId: 1, appealType: 'cancel', reason: '' });
    check('申诉原因为空 -> 400', 400, r.status, r.json.message);

    r = await api('PUT', `/api/appeals/${appealId}/review`, { adminId: 2, decision: 'approved', adminRemark: '冒烟测试通过' });
    check('管理员批准申诉 -> 200', 200, r.status, r.json.message);

    r = await api('PUT', `/api/appeals/${appealId}/review`, { adminId: 2, decision: 'approved' });
    check('重复审核 -> 409', 409, r.status, r.json.message);

    // ---------------- 用户 / 信用分 ----------------
    r = await api('GET', '/api/users/1');
    check('查询用户信用分 -> 200', 200, r.status);
    check('信用分字段为数字', 'number', typeof r.json?.data?.creditScore);

    r = await api('GET', '/api/users/99999');
    check('用户不存在 -> 404', 404, r.status, r.json.message);

    // ---------------- 统计 ----------------
    r = await api('GET', '/api/statistics/overview?adminId=2');
    check('总体统计 -> 200', 200, r.status);
    check('统计值为数字', 'number', typeof r.json?.data?.confirmedCount);

    r = await api('GET', '/api/statistics/overview');
    check('统计无管理员 -> 403', 403, r.status, r.json.message);

    r = await api('GET', '/api/statistics/venues?adminId=2');
    check('场地统计 -> 200', 200, r.status);

    r = await api('GET', '/api/statistics/daily?adminId=2');
    check('每日趋势 -> 200', 200, r.status);
    check('趋势返回数组', true, Array.isArray(r.json?.data));
    check('趋势日期为 YYYY-MM-DD', true, /^\d{4}-\d{2}-\d{2}$/.test(String((r.json.data || [])[0]?.date || '')));

    // ---------------- 爽约自动处理 + 信用分扣减 ----------------
    // 造一条"已开始 20 分钟仍未签到"的预约，交给爽约任务处理
    const before = await api('GET', '/api/users/1');
    const scoreBefore = before.json.data.creditScore;
    const noShowBefore = before.json.data.noShowCount;

    // 时间基准用数据库 NOW()，保证测试库与本机时区不同（如 TiDB）时判定也一致
    const [insPast] = await conn.query(
      `INSERT INTO reservations (reservation_no, user_id, venue_id, start_time, end_time, people, status)
       VALUES (?, 1, 4, DATE_SUB(NOW(), INTERVAL 20 MINUTE), DATE_ADD(NOW(), INTERVAL 10 MINUTE), 1, 'confirmed')`,
      ['ZYN' + Date.now()]
    );
    created.push(insPast.insertId);

    // 直接调用服务（服务端每分钟也会跑一次，两边都有 status 守卫，不会重复处理）
    await processNoShowReservations();

    const [afterRows] = await conn.query(
      'SELECT status FROM reservations WHERE id = ?',
      [insPast.insertId]
    );
    check('超时未签到 -> 状态变 no_show', 'no_show', afterRows[0]?.status);

    const after = await api('GET', '/api/users/1');
    check('爽约后信用分 -5', scoreBefore - 5, after.json.data.creditScore);
    check('爽约后累计次数 +1', noShowBefore + 1, after.json.data.noShowCount);

  } finally {
    // ---------------- 清理 ----------------
    if (appealId) await conn.query('DELETE FROM appeals WHERE id = ?', [appealId]);
    if (idFix) await conn.query('DELETE FROM check_ins WHERE reservation_id = ?', [idFix]);
    if (created.length) {
      await conn.query('DELETE FROM appeals WHERE reservation_id IN (?)', [created]);
      await conn.query('DELETE FROM reservations WHERE id IN (?)', [created]);
    }
    await conn.query(
      'UPDATE users SET suspended_until = NULL, no_show_count = 0, credit_score = 100 WHERE id IN (1, 3)'
    );

    console.log(`\n===== 汇总：通过 ${passCount}，失败 ${failCount} =====`);
    if (failCount > 0) {
      console.log('失败项：');
      results.filter((x) => !x.ok).forEach((x) => console.log(` - ${x.name} 期望=${x.expected} 实际=${x.actual}`));
    }

    await conn.end();
    process.exit(failCount > 0 ? 1 : 0);
  }
})().catch((error) => {
  console.error('脚本异常：', error.message);
  process.exit(2);
});
