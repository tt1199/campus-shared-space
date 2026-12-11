
const express = require('express');
const router = express.Router();
const pool = require('../config/db');
const { toDateTimeString } = require('../utils/datetime');

// 学生签到
router.post('/:reservationId', async (req, res) => {
  const reservationId = Number(req.params.reservationId);

  // DELETE/POST 都可能没有 body，Express 5 下 req.body 可能是 undefined
  const body = req.body || {};
  const userId = body.userId;
  const method = body.method;

  if (!Number.isInteger(reservationId) || reservationId <= 0 ||
      !Number.isInteger(Number(userId)) || Number(userId) <= 0) {
    return res.status(400).json({
      code: 400,
      message: '预约ID或用户ID不正确'
    });
  }

  const checkInMethod = method || 'manual';

  if (!['manual', 'qr_code'].includes(checkInMethod)) {
    return res.status(400).json({
      code: 400,
      message: '签到方式不正确'
    });
  }

  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [rows] = await connection.query(
      `SELECT id, user_id, status, start_time, end_time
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

    if (Number(reservation.user_id) !== Number(userId)) {
      await connection.rollback();
      return res.status(403).json({
        code: 403,
        message: '无权为其他用户的预约签到'
      });
    }

    // 先查是否已经签到过。
    // 顺序很关键：签到成功后预约状态会变成 checked_in，
    // 如果把状态检查放在前面，重复签到永远只会得到 400「状态不允许」，
    // 这里的 409「该预约已经签到」就变成了永远执行不到的死代码。
    const [existing] = await connection.query(
      'SELECT id FROM check_ins WHERE reservation_id = ?',
      [reservationId]
    );

    if (existing.length > 0) {
      await connection.rollback();
      return res.status(409).json({
        code: 409,
        message: '该预约已经签到'
      });
    }

    if (reservation.status !== 'confirmed') {
      await connection.rollback();
      return res.status(400).json({
        code: 400,
        message: '当前预约状态不允许签到'
      });
    }

    const now = new Date();
    const startTime = new Date(reservation.start_time);
    const endTime = new Date(reservation.end_time);

    // 允许预约开始前15分钟至结束时间签到
    const earliestTime = new Date(startTime.getTime() - 15 * 60 * 1000);

    if (now < earliestTime || now > endTime) {
      await connection.rollback();
      return res.status(400).json({
        code: 400,
        message: '当前不在允许签到的时间范围内'
      });
    }

    const checkInTime = new Date();

    await connection.query(
      `INSERT INTO check_ins
       (reservation_id, check_in_time, check_in_method, result)
       VALUES (?, ?, ?, 'success')`,
      [reservationId, checkInTime, checkInMethod]
    );

    await connection.query(
      `UPDATE reservations
       SET status = 'checked_in'
       WHERE id = ?`,
      [reservationId]
    );

    await connection.commit();

    res.json({
      code: 200,
      message: '签到成功',
      data: {
        reservationId,
        userId: Number(userId),
        checkInTime: toDateTimeString(checkInTime),
        status: 'checked_in'
      }
    });

  } catch (error) {
    await connection.rollback();
    console.error('签到失败：', error.message);

    res.status(500).json({
      code: 500,
      message: '签到失败'
    });
  } finally {
    connection.release();
  }
});

// 查询签到记录
router.get('/:reservationId', async (req, res) => {
  const reservationId = Number(req.params.reservationId);

  if (!Number.isInteger(reservationId) || reservationId <= 0) {
    return res.status(400).json({
      code: 400,
      message: '预约ID不正确'
    });
  }

  try {
    const [rows] = await pool.query(
      `SELECT
        c.id,
        c.reservation_id,
        DATE_FORMAT(c.check_in_time, '%Y-%m-%d %H:%i:%s') AS check_in_time,
        c.check_in_method,
        c.result,
        c.remark
       FROM check_ins c
       WHERE c.reservation_id = ?`,
      [reservationId]
    );

    res.json({
      code: 200,
      message: '签到记录查询成功',
      data: rows
    });

  } catch (error) {
    console.error('查询签到记录失败：', error.message);

    res.status(500).json({
      code: 500,
      message: '查询签到记录失败'
    });
  }
});

module.exports = router;
