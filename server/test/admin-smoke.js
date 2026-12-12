// 管理后台 / 鉴权 / 上传 / SPA 兜底 冒烟测试
//
// 用法：先启动后端（npm start），再执行 npm run test:admin
// 依赖：demo 账号已由 npm run seed 创建（默认密码 Zhiyue@2026）

const BASE = process.env.API_BASE || 'http://127.0.0.1:3000';
const PASSWORD = process.env.DEMO_PASSWORD || 'Zhiyue@2026';

const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

let pass = 0;
let fail = 0;

function check(name, expected, actual, extra) {
  const ok = expected === actual;
  ok ? pass++ : fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  期望=${expected} 实际=${actual}${extra ? '  ' + extra : ''}`);
}

async function api(method, path, body, token) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = 'Bearer ' + token;

  const res = await fetch(BASE + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });

  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (e) { json = null; }

  return { status: res.status, json, text, contentType: res.headers.get('content-type') || '' };
}

async function login(account) {
  const res = await api('POST', '/api/auth/login', { account, password: PASSWORD });
  return res;
}

(async () => {
  // ---------- 健康检查 ----------
  let r = await api('GET', '/api/health');
  check('健康检查', 200, r.status);

  // ---------- 登录 ----------
  r = await login('TEST001');
  check('学生登录成功', 200, r.status, r.json && r.json.message);
  const studentToken = r.json && r.json.data && r.json.data.token;
  check('学生角色正确', 'student', r.json && r.json.data && r.json.data.user.role);

  r = await api('POST', '/api/auth/login', { account: 'TEST001', password: 'wrong-password' });
  check('密码错误 -> 401', 401, r.status);

  r = await api('POST', '/api/auth/login', { account: 'NOBODY', password: PASSWORD });
  check('账号不存在 -> 401', 401, r.status);

  r = await api('POST', '/api/auth/login', {});
  check('空账号密码 -> 400', 400, r.status);

  r = await login('ADMIN001');
  check('学院管理员登录成功', 200, r.status);
  const adminToken = r.json.data.token;
  const adminId = r.json.data.user.id;

  r = await login('VENUE001');
  check('场地管理员登录成功', 200, r.status);
  const venueToken = r.json.data.token;

  // ---------- 鉴权 ----------
  r = await api('GET', '/api/auth/me');
  check('无令牌访问 me -> 401', 401, r.status);

  r = await api('GET', '/api/auth/me', undefined, adminToken);
  check('带令牌访问 me', 200, r.status);
  check('me 返回角色', 'college_admin', r.json.data.role);

  r = await api('GET', '/api/admin/overview');
  check('无令牌访问管理接口 -> 401', 401, r.status);

  r = await api('GET', '/api/admin/overview', undefined, studentToken);
  check('学生访问管理接口 -> 403', 403, r.status);

  r = await api('GET', '/api/admin/overview', undefined, adminToken);
  check('管理员访问概览', 200, r.status);
  check('概览返回字段', 'number', typeof (r.json.data && r.json.data.totalReservations));

  // ---------- 角色边界 ----------
  r = await api('POST', '/api/admin/venues', { name: 'X', location: 'Y', capacity: 4, openTime: '08:00', closeTime: '20:00' }, venueToken);
  check('场地管理员建场地 -> 403', 403, r.status);

  r = await api('GET', '/api/admin/venues', undefined, venueToken);
  check('场地管理员查场地 -> 200', 200, r.status);

  // ---------- 预约管理 ----------
  r = await api('GET', '/api/admin/reservations?page=1&pageSize=5', undefined, adminToken);
  check('预约列表分页', 200, r.status);
  check('分页返回 list', true, Array.isArray(r.json.data.list));
  check('分页 pageSize 生效', true, r.json.data.list.length <= 5);

  r = await api('GET', '/api/admin/reservations?status=cancelled', undefined, adminToken);
  check('按状态筛选', 200, r.status);
  check('筛选结果状态一致', true, (r.json.data.list || []).every((x) => x.status === 'cancelled'));

  r = await api('GET', '/api/admin/reservations?keyword=不存在的关键字', undefined, adminToken);
  check('关键字无结果', 0, r.json.data.total);

  // ---------- 用户 / 时段规则 ----------
  r = await api('GET', '/api/admin/users', undefined, adminToken);
  check('用户列表', 200, r.status);
  check('用户数 >= 3', true, r.json.data.length >= 3);

  r = await api('GET', '/api/admin/slots', undefined, adminToken);
  check('时段规则列表', 200, r.status);
  check('时段规则 >= 5 条', true, r.json.data.length >= 5);

  // ---------- 上传（本地驱动） ----------
  r = await api('GET', '/api/uploads/config');
  check('上传配置', 200, r.status);

  r = await api('POST', '/api/uploads', {
    filename: 'selftest.png',
    contentType: 'image/png',
    dataBase64: PNG_BASE64,
    scene: 'venue_image'
  });
  check('上传图片 -> 201', 201, r.status, r.json && r.json.message);
  const uploadUrl = r.json && r.json.data && r.json.data.url;
  check('返回可访问 URL', true, !!uploadUrl);

  if (uploadUrl) {
    const fileRes = await fetch(BASE + uploadUrl);
    check('上传后可访问', 200, fileRes.status);
    check('返回图片类型', true, (fileRes.headers.get('content-type') || '').includes('image'));
  }

  r = await api('POST', '/api/uploads', {
    filename: 'x.txt',
    contentType: 'text/plain',
    dataBase64: 'aGVsbG8='
  });
  check('非图片类型 -> 400', 400, r.status);

  r = await api('POST', '/api/uploads', { filename: 'x.png', contentType: 'image/png' });
  check('缺少数据 -> 400', 400, r.status);

  // ---------- 场地图片写入（只存 URL） ----------
  if (uploadUrl) {
    r = await api('PATCH', '/api/admin/venues/1', { imageUrl: uploadUrl }, adminToken);
    check('场地写入图片 URL', 200, r.status);

    r = await api('GET', '/api/admin/venues', undefined, adminToken);
    const venue = (r.json.data || []).find((v) => Number(v.id) === 1);
    check('场地图片已保存', true, !!(venue && venue.image_url));

    // 复原，避免影响演示数据
    await api('PATCH', '/api/admin/venues/1', { imageUrl: '' }, adminToken);
  }

  // ---------- 管理端取消预约 ----------
  r = await api('POST', '/api/admin/reservations/999999/cancel', { reason: '测试' }, adminToken);
  check('取消不存在预约 -> 404', 404, r.status);

  // ---------- 申诉待审（管理端沿用 adminId 校验） ----------
  r = await api('GET', '/api/appeals/pending?adminId=' + adminId);
  check('管理端待审申诉', 200, r.status);

  // ---------- SPA 兜底 ----------
  r = await api('GET', '/');
  check('根路径返回管理后台 -> 200', 200, r.status);
  check('根路径是 HTML', true, r.contentType.includes('text/html'));
  check('根路径未被接口占用', true, r.text.includes('id="app"'));

  r = await api('GET', '/reservations');
  check('子路由刷新返回页面 -> 200', 200, r.status);
  check('子路由返回 HTML', true, r.contentType.includes('text/html'));
  check('返回的是管理后台入口', true, r.text.includes('id="app"'));

  r = await api('GET', '/style.css');
  check('静态样式可访问', 200, r.status);

  r = await api('GET', '/api/not-exist');
  check('接口 404 仍是 JSON', 404, r.status);
  check('404 是 JSON', true, r.json && r.json.code === 404);

  console.log(`\n===== 汇总：通过 ${pass}，失败 ${fail} =====`);
  process.exit(fail > 0 ? 1 : 0);
})().catch((error) => {
  console.error('脚本异常：', error.message);
  process.exit(2);
});
