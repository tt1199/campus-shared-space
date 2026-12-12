// 管理后台接口（需要登录 + 管理角色）
//
// 与学生端接口分开：学生端用 userId，管理端用 Bearer 令牌，
// 权限由 middleware/auth.js 的 requireRole 统一把关。

const express = require('express');
const pool = require('../config/db');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

// 所有管理接口都要求登录，且角色为学院管理员或场地管理员
router.use(requireAuth, requireRole('college_admin', 'venue_admin'));

const ADMIN_ONLY = requireRole('college_admin');

const STATUS_TEXT = {
  pending: '待确认',
  confirmed: '待使用',
  checked_in: '已签到',
  completed: '已完成',
  cancelled: '已取消',
  expired: '已失效',
  no_show: '已爽约'
};

// ==================== 仪表盘 ====================
router.get('/overview', async (req, res) => {
  try {
    const [[counts]] = await pool.query(`
      SELECT
        COUNT(*) AS totalReservations,
        CAST(COALESCE(SUM(status = 'confirmed'), 0) AS UNSIGNED)   AS confirmedCount,
        CAST(COALESCE(SUM(status = 'checked_in'), 0) AS UNSIGNED)  AS checkedInCount,
        CAST(COALESCE(SUM(status = 'completed'), 0) AS UNSIGNED)   AS completedCount,
        CAST(COALESCE(SUM(status = 'cancelled'), 0) AS UNSIGNED)   AS cancelledCount,
        CAST(COALESCE(SUM(status = 'no_show'), 0) AS UNSIGNED)     AS noShowCount
      FROM reservations
    `);

    const [[users]] = await pool.query(
      `SELECT COUNT(*) AS totalUsers,
              CAST(COALESCE(SUM(suspended_until > NOW()), 0) AS UNSIGNED) AS suspendedUsers
         FROM users WHERE role = 'student'`
    );

    const [[venues]] = await pool.query(
      'SELECT COUNT(*) AS totalVenues, CAST(COALESCE(SUM(status = \'available\'), 0) AS UNSIGNED) AS availableVenues FROM venues'
    );

    const [[pending]] = await pool.query(
      'SELECT COUNT(*) AS pendingAppeals FROM appeals WHERE status = \'pending\''
    );

    const [today] = await pool.query(`
      SELECT
        r.id,
        r.reservation_no,
        u.name AS user_name,
        v.name AS venue_name,
        DATE_FORMAT(r.start_time, '%Y-%m-%d %H:%i:%s') AS start_time,
        DATE_FORMAT(r.end_time, '%Y-%m-%d %H:%i:%s') AS end_time,
        r.status
      FROM reservations r
      INNER JOIN users u ON r.user_id = u.id
      INNER JOIN venues v ON r.venue_id = v.id
      WHERE DATE(r.start_time) = CURDATE()
      ORDER BY r.start_time ASC
      LIMIT 20
    `);

    res.json({
      code: 200,
      message: '概览获取成功',
      data: {
        ...counts,
        ...users,
        ...venues,
        ...pending,
        todayReservations: today.map((item) => ({
          ...item,
          statusText: STATUS_TEXT[item.status] || item.status
        }))
      }
    });
  } catch (error) {
    console.error('管理端概览失败：', error.message);
    res.status(500).json({ code: 500, message: '获取概览失败' });
  }
});

// ==================== 预约管理 ====================
router.get('/reservations', async (req, res) => {
  try {
    const status = String(req.query.status || '').trim();
    const venueId = Number(req.query.venueId) || 0;
    const keyword = String(req.query.keyword || '').trim();
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize) || 20));
    const offset = (page - 1) * pageSize;

    const where = [];
    const params = [];

    if (status) {
      where.push('r.status = ?');
      params.push(status);
    }

    if (venueId > 0) {
      where.push('r.venue_id = ?');
      params.push(venueId);
    }

    if (keyword) {
      where.push('(r.reservation_no LIKE ? OR u.name LIKE ? OR v.name LIKE ?)');
      params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const [[totalRow]] = await pool.query(
      `SELECT COUNT(*) AS total
         FROM reservations r
         INNER JOIN users u ON r.user_id = u.id
         INNER JOIN venues v ON r.venue_id = v.id
         ${whereSql}`,
      params
    );

    const [rows] = await pool.query(
      `SELECT
         r.id,
         r.reservation_no,
         r.user_id,
         u.name AS user_name,
         r.venue_id,
         v.name AS venue_name,
         DATE_FORMAT(r.start_time, '%Y-%m-%d %H:%i:%s') AS start_time,
         DATE_FORMAT(r.end_time, '%Y-%m-%d %H:%i:%s') AS end_time,
         r.people,
         r.status,
         r.cancel_reason,
         DATE_FORMAT(r.created_at, '%Y-%m-%d %H:%i:%s') AS created_at
       FROM reservations r
       INNER JOIN users u ON r.user_id = u.id
       INNER JOIN venues v ON r.venue_id = v.id
       ${whereSql}
       ORDER BY r.start_time DESC
       LIMIT ? OFFSET ?`,
      [...params, pageSize, offset]
    );

    res.json({
      code: 200,
      message: '预约列表获取成功',
      data: {
        total: Number(totalRow.total),
        page,
        pageSize,
        list: rows.map((item) => ({
          ...item,
          statusText: STATUS_TEXT[item.status] || item.status
        }))
      }
    });
  } catch (error) {
    console.error('管理端预约列表失败：', error.message);
    res.status(500).json({ code: 500, message: '获取预约列表失败' });
  }
});

// 管理员强制取消预约（不受"是否已开始"限制，但保留状态校验）
router.post('/reservations/:id/cancel', async (req, res) => {
  const id = Number(req.params.id);
  const reason = String((req.body && req.body.reason) || '').trim() || '管理员取消';

  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ code: 400, message: '预约ID不正确' });
  }

  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [rows] = await connection.query(
      'SELECT id, status FROM reservations WHERE id = ? FOR UPDATE',
      [id]
    );

    if (rows.length === 0) {
      await connection.rollback();
      return res.status(404).json({ code: 404, message: '预约记录不存在' });
    }

    if (!['pending', 'confirmed'].includes(rows[0].status)) {
      await connection.rollback();
      return res.status(400).json({
        code: 400,
        message: `当前状态（${STATUS_TEXT[rows[0].status] || rows[0].status}）不允许取消`
      });
    }

    await connection.query(
      'UPDATE reservations SET status = \'cancelled\', cancel_reason = ? WHERE id = ?',
      [reason, id]
    );

    await connection.commit();

    res.json({
      code: 200,
      message: '预约已由管理员取消',
      data: { id, status: 'cancelled', reason }
    });
  } catch (error) {
    await connection.rollback();
    console.error('管理员取消预约失败：', error.message);
    res.status(500).json({ code: 500, message: '取消预约失败' });
  } finally {
    connection.release();
  }
});

// ==================== 用户管理 ====================
router.get('/users', async (req, res) => {
  try {
    const keyword = String(req.query.keyword || '').trim();
    const params = [];
    let whereSql = '';

    if (keyword) {
      whereSql = 'WHERE name LIKE ? OR student_no LIKE ?';
      params.push(`%${keyword}%`, `%${keyword}%`);
    }

    const [rows] = await pool.query(
      `SELECT
         id,
         name,
         student_no,
         role,
         credit_score,
         no_show_count,
         DATE_FORMAT(suspended_until, '%Y-%m-%d %H:%i:%s') AS suspended_until,
         (suspended_until IS NOT NULL AND suspended_until > NOW()) AS is_suspended
       FROM users
       ${whereSql}
       ORDER BY id ASC`,
      params
    );

    res.json({
      code: 200,
      message: '用户列表获取成功',
      data: rows.map((item) => ({
        ...item,
        isSuspended: Number(item.is_suspended) === 1
      }))
    });
  } catch (error) {
    console.error('管理端用户列表失败：', error.message);
    res.status(500).json({ code: 500, message: '获取用户列表失败' });
  }
});

// 解除停权（仅学院管理员）
router.post('/users/:id/unsuspend', ADMIN_ONLY, async (req, res) => {
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ code: 400, message: '用户ID不正确' });
  }

  try {
    const [result] = await pool.query(
      'UPDATE users SET suspended_until = NULL WHERE id = ?',
      [id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ code: 404, message: '用户不存在' });
    }

    res.json({ code: 200, message: '已解除停权', data: { id } });
  } catch (error) {
    console.error('解除停权失败：', error.message);
    res.status(500).json({ code: 500, message: '解除停权失败' });
  }
});

// ==================== 场地管理 ====================
router.get('/venues', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT id, name, location, description, image_url, capacity,
              TIME_FORMAT(open_time, '%H:%i')  AS open_time,
              TIME_FORMAT(close_time, '%H:%i') AS close_time,
              status,
              DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
         FROM venues ORDER BY id ASC`
    );

    res.json({ code: 200, message: '场地列表获取成功', data: rows });
  } catch (error) {
    console.error('管理端场地列表失败：', error.message);
    res.status(500).json({ code: 500, message: '获取场地列表失败' });
  }
});

const VENUE_STATUS = ['available', 'maintenance', 'disabled'];
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

router.post('/venues', ADMIN_ONLY, async (req, res) => {
  const body = req.body || {};
  const name = String(body.name || '').trim();
  const location = String(body.location || '').trim();
  const description = String(body.description || '').trim();
  const capacity = Number(body.capacity);
  const openTime = String(body.openTime || '');
  const closeTime = String(body.closeTime || '');
  const status = String(body.status || 'available');

  if (!name || !location) {
    return res.status(400).json({ code: 400, message: '场地名称和位置不能为空' });
  }
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 200) {
    return res.status(400).json({ code: 400, message: '容量必须是1至200之间的整数' });
  }
  if (!TIME_RE.test(openTime) || !TIME_RE.test(closeTime) || openTime >= closeTime) {
    return res.status(400).json({ code: 400, message: '开放时间格式不正确，且关闭时间必须晚于开放时间' });
  }
  if (!VENUE_STATUS.includes(status)) {
    return res.status(400).json({ code: 400, message: '场地状态不正确' });
  }

  try {
    const [result] = await pool.query(
      `INSERT INTO venues (name, location, description, capacity, open_time, close_time, status)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [name, location, description || null, capacity, openTime, closeTime, status]
    );

    res.status(201).json({
      code: 201,
      message: '场地创建成功',
      data: { id: result.insertId }
    });
  } catch (error) {
    console.error('创建场地失败：', error.message);
    res.status(500).json({ code: 500, message: '创建场地失败' });
  }
});

router.patch('/venues/:id', ADMIN_ONLY, async (req, res) => {
  const id = Number(req.params.id);
  const body = req.body || {};

  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ code: 400, message: '场地ID不正确' });
  }

  const fields = [];
  const params = [];

  if (body.name !== undefined) {
    const name = String(body.name).trim();
    if (!name) return res.status(400).json({ code: 400, message: '场地名称不能为空' });
    fields.push('name = ?');
    params.push(name);
  }

  if (body.location !== undefined) {
    const location = String(body.location).trim();
    if (!location) return res.status(400).json({ code: 400, message: '场地位置不能为空' });
    fields.push('location = ?');
    params.push(location);
  }

  if (body.capacity !== undefined) {
    const capacity = Number(body.capacity);
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 200) {
      return res.status(400).json({ code: 400, message: '容量必须是1至200之间的整数' });
    }
    fields.push('capacity = ?');
    params.push(capacity);
  }

  if (body.openTime !== undefined || body.closeTime !== undefined) {
    const openTime = String(body.openTime || '');
    const closeTime = String(body.closeTime || '');
    if (!TIME_RE.test(openTime) || !TIME_RE.test(closeTime) || openTime >= closeTime) {
      return res.status(400).json({ code: 400, message: '开放时间格式不正确' });
    }
    fields.push('open_time = ?', 'close_time = ?');
    params.push(openTime, closeTime);
  }

  if (body.status !== undefined) {
    if (!VENUE_STATUS.includes(String(body.status))) {
      return res.status(400).json({ code: 400, message: '场地状态不正确' });
    }
    fields.push('status = ?');
    params.push(String(body.status));
  }

  // 图片地址：只存 URL 字符串，二进制在对象存储里
  if (body.imageUrl !== undefined) {
    const imageUrl = String(body.imageUrl || '').trim();
    // 允许对象存储的绝对地址，也允许本地驱动的 /uploads/... 相对地址
    if (imageUrl && !/^(https?:\/\/|\/uploads\/)/.test(imageUrl)) {
      return res.status(400).json({ code: 400, message: '图片地址必须是 http(s) URL 或 /uploads/ 路径' });
    }
    fields.push('image_url = ?');
    params.push(imageUrl || null);
  }

  if (fields.length === 0) {
    return res.status(400).json({ code: 400, message: '没有需要更新的字段' });
  }

  try {
    params.push(id);
    const [result] = await pool.query(
      `UPDATE venues SET ${fields.join(', ')} WHERE id = ?`,
      params
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ code: 404, message: '场地不存在' });
    }

    res.json({ code: 200, message: '场地更新成功', data: { id } });
  } catch (error) {
    console.error('更新场地失败：', error.message);
    res.status(500).json({ code: 500, message: '更新场地失败' });
  }
});

// ==================== 时段规则 ====================
router.get('/slots', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT id, name,
              TIME_FORMAT(start_time, '%H:%i') AS start_time,
              TIME_FORMAT(end_time, '%H:%i')   AS end_time,
              min_duration, max_duration, enabled, note
         FROM time_slot_rules
        ORDER BY start_time ASC`
    );

    res.json({ code: 200, message: '时段规则获取成功', data: rows });
  } catch (error) {
    console.error('获取时段规则失败：', error.message);
    res.status(500).json({ code: 500, message: '获取时段规则失败' });
  }
});

router.post('/slots', ADMIN_ONLY, async (req, res) => {
  const body = req.body || {};
  const name = String(body.name || '').trim();
  const startTime = String(body.startTime || '');
  const endTime = String(body.endTime || '');
  const minDuration = Number(body.minDuration || 20);
  const maxDuration = Number(body.maxDuration || 180);
  const note = String(body.note || '').trim();

  if (!name) {
    return res.status(400).json({ code: 400, message: '时段名称不能为空' });
  }
  if (!TIME_RE.test(startTime) || !TIME_RE.test(endTime) || startTime >= endTime) {
    return res.status(400).json({ code: 400, message: '时段起止时间不正确' });
  }
  if (!Number.isInteger(minDuration) || minDuration < 10 ||
      !Number.isInteger(maxDuration) || maxDuration > 480 ||
      minDuration > maxDuration) {
    return res.status(400).json({ code: 400, message: '时长范围不正确' });
  }

  try {
    const [result] = await pool.query(
      `INSERT INTO time_slot_rules (name, start_time, end_time, min_duration, max_duration, note)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [name, startTime, endTime, minDuration, maxDuration, note || null]
    );

    res.status(201).json({ code: 201, message: '时段规则创建成功', data: { id: result.insertId } });
  } catch (error) {
    console.error('创建时段规则失败：', error.message);
    res.status(500).json({ code: 500, message: '创建时段规则失败' });
  }
});

router.patch('/slots/:id', ADMIN_ONLY, async (req, res) => {
  const id = Number(req.params.id);
  const body = req.body || {};

  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ code: 400, message: '时段ID不正确' });
  }

  if (body.enabled === undefined) {
    return res.status(400).json({ code: 400, message: '仅支持启用/停用时段规则' });
  }

  try {
    const [result] = await pool.query(
      'UPDATE time_slot_rules SET enabled = ? WHERE id = ?',
      [body.enabled ? 1 : 0, id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ code: 404, message: '时段规则不存在' });
    }

    res.json({ code: 200, message: '时段规则已更新', data: { id, enabled: !!body.enabled } });
  } catch (error) {
    console.error('更新时段规则失败：', error.message);
    res.status(500).json({ code: 500, message: '更新时段规则失败' });
  }
});

module.exports = router;
