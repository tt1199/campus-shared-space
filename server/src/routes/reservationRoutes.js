
const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const pool = require('../config/db');
const { toDateTimeString } = require('../utils/datetime');

const MIN_DURATION = 20;
const MAX_DURATION = 180;
const GAP_MINUTES = 15;
const MAX_ADVANCE_DAYS = 3;

// 查询用户的预约列表
router.get('/user/:userId', async (req, res) => {
  const userId = Number(req.params.userId);

  if (!Number.isInteger(userId) || userId <= 0) {
    return res.status(400).json({
      code: 400,
      message: '用户ID不正确'
    });
  }

  try {
    const [rows] = await pool.query(
      `SELECT
        r.id,
        r.reservation_no,
        r.user_id,
        r.venue_id,
        v.name AS venue_name,
        v.location AS venue_location,
        DATE_FORMAT(r.start_time, '%Y-%m-%d %H:%i:%s') AS start_time,
        DATE_FORMAT(r.end_time, '%Y-%m-%d %H:%i:%s') AS end_time,
        r.people,
        DATE_FORMAT(r.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
        r.status
      FROM reservations r
      INNER JOIN venues v ON r.venue_id = v.id
      WHERE r.user_id = ?
      ORDER BY r.start_time DESC`,
      [userId]
    );

    res.json({
      code: 200,
      message: '预约列表获取成功',
      data: rows
    });

  } catch (error) {
    console.error('查询预约列表失败：', error.message);

    res.status(500).json({
      code: 500,
      message: '查询预约列表失败'
    });
  }
});

// 查询单条预约（签到页需要按 id 取一条真实记录）
// 注意：必须声明在 GET /user/:userId 之后，否则 /user/1 会被 /:id 抢先匹配。
router.get('/:id', async (req, res) => {
  const reservationId = Number(req.params.id);
  const userId = req.query.userId === undefined ? null : Number(req.query.userId);

  if (!Number.isInteger(reservationId) || reservationId <= 0) {
    return res.status(400).json({
      code: 400,
      message: '预约ID不正确'
    });
  }

  if (userId !== null && (!Number.isInteger(userId) || userId <= 0)) {
    return res.status(400).json({
      code: 400,
      message: '用户ID不正确'
    });
  }

  try {
    const [rows] = await pool.query(
      `SELECT
         r.id,
         r.reservation_no,
         r.user_id,
         r.venue_id,
         v.name AS venue_name,
         v.location AS venue_location,
         DATE_FORMAT(r.start_time, '%Y-%m-%d %H:%i:%s') AS start_time,
         DATE_FORMAT(r.end_time, '%Y-%m-%d %H:%i:%s') AS end_time,
         r.people,
         DATE_FORMAT(r.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
         r.status,
         r.cancel_reason
       FROM reservations r
       INNER JOIN venues v ON r.venue_id = v.id
       WHERE r.id = ?`,
      [reservationId]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        code: 404,
        message: '预约记录不存在'
      });
    }

    if (userId !== null && Number(rows[0].user_id) !== userId) {
      return res.status(403).json({
        code: 403,
        message: '无权查看其他用户的预约'
      });
    }

    res.json({
      code: 200,
      message: '预约详情获取成功',
      data: rows[0]
    });

  } catch (error) {
    console.error('查询预约详情失败：', error.message);

    res.status(500).json({
      code: 500,
      message: '查询预约详情失败'
    });
  }
});

// 创建预约
router.post('/', async (req, res) => {
  const body = req.body || {};
  const { userId, venueId, startTime, endTime } = body;

  // 人数：未传时按 1 人处理（兼容旧调用），传了必须是 1~100 的整数
  const people = (body.people === undefined || body.people === null || body.people === '')
    ? 1
    : Number(body.people);

  if (!Number.isInteger(people) || people < 1 || people > 100) {
    return res.status(400).json({
      code: 400,
      message: '预约人数必须是1至100之间的整数'
    });
  }

  if (!userId || !venueId || !startTime || !endTime) {
    return res.status(400).json({
      code: 400,
      message: '预约参数不能为空'
    });
  }

  const start = new Date(startTime);
  const end = new Date(endTime);

  if (Number.isNaN(start.getTime()) ||
      Number.isNaN(end.getTime())) {
    return res.status(400).json({
      code: 400,
      message: '时间格式不正确'
    });
  }

  const now = new Date();
  const duration = (end - start) / 60000;
  const maxDate = new Date(
    now.getTime() + MAX_ADVANCE_DAYS * 24 * 60 * 60 * 1000
  );

  if (start <= now || start > maxDate) {
    return res.status(400).json({
      code: 400,
      message: '只能预约当前时间之后、未来3天以内的时段'
    });
  }

  if (end <= start) {
    return res.status(400).json({
      code: 400,
      message: '结束时间必须晚于开始时间'
    });
  }

  if (duration < MIN_DURATION || duration % MIN_DURATION !== 0) {
    return res.status(400).json({
      code: 400,
      message: '预约时长必须是20分钟的整数倍'
    });
  }

  if (duration > MAX_DURATION) {
    return res.status(400).json({
      code: 400,
      message: '单次预约不能超过3小时'
    });
  }

  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [venues] = await connection.query(
      `SELECT id, status, capacity, open_time, close_time
       FROM venues WHERE id = ? FOR UPDATE`,
      [venueId]
    );

    if (venues.length === 0 ||
        venues[0].status !== 'available') {
      await connection.rollback();
      return res.status(404).json({
        code: 404,
        message: '场地不存在或暂不可预约'
      });
    }

    // 人数不得超过场地容量：前端也校验，但业务规则必须由后端独立把关
    if (people > Number(venues[0].capacity)) {
      await connection.rollback();
      return res.status(400).json({
        code: 400,
        message: `预约人数超过场地容量（最多${venues[0].capacity}人）`
      });
    }

    const [users] = await connection.query(
      'SELECT id, suspended_until FROM users WHERE id = ?',
      [userId]
    );

    if (users.length === 0) {
      await connection.rollback();
      return res.status(404).json({
        code: 404,
        message: '用户不存在'
      });
    }

    if (users[0].suspended_until &&
        new Date(users[0].suspended_until) > now) {
      await connection.rollback();
      return res.status(403).json({
        code: 403,
        message: '用户处于预约停权期'
      });
    }

    const clock = date => date.toTimeString().slice(0, 8);

    if (
      start.toDateString() !== end.toDateString() ||
      clock(start) < String(venues[0].open_time) ||
      clock(end) > String(venues[0].close_time)
    ) {
      await connection.rollback();
      return res.status(400).json({
        code: 400,
        message: '预约时间超出场地开放时间'
      });
    }

    // 注意：TiDB 默认隔离级别下，普通 SELECT 是事务开始时的快照读。
    // 即使前面已经用 FOR UPDATE 锁住场地行，等锁结束后再普通 SELECT，
    // 仍可能看不到其他事务刚刚提交的预约（并发测试曾出现 50 并发插入 10 条）。
    // 因此冲突查询必须也用 FOR UPDATE 走当前读；场地行锁负责串行化，冲突查询读取最新已提交数据。
    const [conflicts] = await connection.query(
      `SELECT id FROM reservations
       WHERE venue_id = ?
       AND status IN ('pending', 'confirmed', 'checked_in')
       AND start_time < DATE_ADD(?, INTERVAL ? MINUTE)
       AND end_time > DATE_SUB(?, INTERVAL ? MINUTE)
       LIMIT 1 FOR UPDATE`,
      [venueId, end, GAP_MINUTES, start, GAP_MINUTES]
    );

    if (conflicts.length > 0) {
      await connection.rollback();
      return res.status(409).json({
        code: 409,
        message: '该时段已被预约，或与其他预约间隔不足15分钟'
      });
    }

    const reservationNo =
      'ZY' + Date.now() + crypto.randomBytes(3).toString('hex');

    const [result] = await connection.query(
      `INSERT INTO reservations
       (reservation_no, user_id, venue_id, start_time, end_time, people, status)
       VALUES (?, ?, ?, ?, ?, ?, 'confirmed')`,
      [reservationNo, userId, venueId, start, end, people]
    );

    await connection.commit();

    res.status(201).json({
      code: 201,
      message: '预约创建成功',
      data: {
        id: result.insertId,
        reservationNo,
        userId,
        venueId,
        startTime: toDateTimeString(start),
        endTime: toDateTimeString(end),
        people,
        status: 'confirmed'
      }
    });

  } catch (error) {
    await connection.rollback();
    console.error('创建预约失败：', error.message);

    res.status(500).json({
      code: 500,
      message: '服务器内部错误，预约创建失败'
    });
  } finally {
    connection.release();
  }
});

// 取消预约
router.delete('/:id', async (req, res) => {
  const reservationId = Number(req.params.id);

  // 兼容两种传参方式：
  //   1) 查询参数  DELETE /api/reservations/8?userId=1   （小程序当前写法）
  //   2) 请求体    DELETE /api/reservations/8  { "userId": 1 }
  // 注意：DELETE 请求经常没有 body，Express 5 下 req.body 可能是 undefined，
  // 所以这里不能直接解构 req.body，否则会抛 TypeError 变成 500。
  const body = req.body || {};
  const userId = body.userId !== undefined ? body.userId : req.query.userId;
  const reason = body.reason !== undefined ? body.reason : req.query.reason;

  if (!Number.isInteger(reservationId) || reservationId <= 0) {
    return res.status(400).json({
      code: 400,
      message: '预约ID不正确'
    });
  }

  if (!userId) {
    return res.status(400).json({
      code: 400,
      message: '用户ID不能为空'
    });
  }

  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    // 查询预约并锁定记录
    const [rows] = await connection.query(
      `SELECT id, user_id, status, start_time
       FROM reservations
       WHERE id = ?
       FOR UPDATE`,
      [reservationId]
    );

    if (rows.length === 0) {
      await connection.rollback();
      return res.status(404).json({
        code: 404,
        message: '预约记录不存在'
      });
    }

    const reservation = rows[0];

    // 检查预约归属
    if (Number(reservation.user_id) !== Number(userId)) {
      await connection.rollback();
      return res.status(403).json({
        code: 403,
        message: '无权取消其他用户的预约'
      });
    }

    // 检查预约状态
    if (reservation.status !== 'confirmed' &&
        reservation.status !== 'pending') {
      await connection.rollback();
      return res.status(400).json({
        code: 400,
        message: '当前预约状态不允许取消'
      });
    }

    // 只能取消尚未开始的预约
    if (new Date(reservation.start_time).getTime() <= Date.now()) {
      await connection.rollback();
      return res.status(400).json({
        code: 400,
        message: '预约已经开始，不能取消'
      });
    }

    // 更新预约状态
    await connection.query(
      `UPDATE reservations
       SET status = 'cancelled',
           cancel_reason = ?
       WHERE id = ?`,
      [reason || '用户主动取消', reservationId]
    );

    await connection.commit();

    res.json({
      code: 200,
      message: '预约取消成功',
      data: {
        reservationId: Number(reservationId),
        status: 'cancelled'
      }
    });

  } catch (error) {
    await connection.rollback();

    console.error('取消预约失败：', error.message);

    res.status(500).json({
      code: 500,
      message: '取消预约失败'
    });
  } finally {
    connection.release();
  }
});

module.exports = router;
