
const express = require('express');
const router = express.Router();
const pool = require('../config/db');

// 学生提交申诉
router.post('/', async (req, res) => {
  // 没有 body 时 req.body 为 undefined，直接解构会抛 TypeError 变成 500
  const body = req.body || {};
  const { reservationId, userId, appealType, reason } = body;

  if (
    !Number.isInteger(Number(reservationId)) ||
    Number(reservationId) <= 0 ||
    !Number.isInteger(Number(userId)) ||
    Number(userId) <= 0
  ) {
    return res.status(400).json({
      code: 400,
      message: '预约ID或用户ID不正确'
    });
  }

  if (!['cancel', 'no_show_appeal'].includes(appealType)) {
    return res.status(400).json({
      code: 400,
      message: '申诉类型不正确'
    });
  }

  if (typeof reason !== 'string' || !reason.trim() || reason.trim().length > 1000) {
    return res.status(400).json({
      code: 400,
      message: '申诉原因不能为空，且不能超过1000字'
    });
  }

  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [reservations] = await connection.query(
      `SELECT id, user_id, status
       FROM reservations
       WHERE id = ?
       FOR UPDATE`,
      [Number(reservationId)]
    );

    if (reservations.length === 0) {
      await connection.rollback();
      return res.status(404).json({
        code: 404,
        message: '预约记录不存在'
      });
    }

    const reservation = reservations[0];

    if (Number(reservation.user_id) !== Number(userId)) {
      await connection.rollback();
      return res.status(403).json({
        code: 403,
        message: '不能为其他用户的预约提交申诉'
      });
    }

    if (
      appealType === 'no_show_appeal' &&
      reservation.status !== 'no_show'
    ) {
      await connection.rollback();
      return res.status(400).json({
        code: 400,
        message: '只有爽约记录才能提交爽约申诉'
      });
    }

    if (
      appealType === 'cancel' &&
      reservation.status !== 'cancelled'
    ) {
      await connection.rollback();
      return res.status(400).json({
        code: 400,
        message: '只有已取消的预约才能提交取消申诉'
      });
    }

    const [existing] = await connection.query(
      `SELECT id
       FROM appeals
       WHERE reservation_id = ?
         AND appeal_type = ?
         AND status = 'pending'
       LIMIT 1`,
      [Number(reservationId), appealType]
    );

    if (existing.length > 0) {
      await connection.rollback();
      return res.status(409).json({
        code: 409,
        message: '该预约已有待审核的同类型申诉'
      });
    }

    const [result] = await connection.query(
      `INSERT INTO appeals
       (reservation_id, user_id, appeal_type, reason, status)
       VALUES (?, ?, ?, ?, 'pending')`,
      [
        Number(reservationId),
        Number(userId),
        appealType,
        reason.trim()
      ]
    );

    await connection.commit();

    res.status(201).json({
      code: 201,
      message: '申诉提交成功',
      data: {
        appealId: result.insertId,
        reservationId: Number(reservationId),
        status: 'pending'
      }
    });

  } catch (error) {
    await connection.rollback();
    console.error('提交申诉失败：', error.message);

    res.status(500).json({
      code: 500,
      message: '提交申诉失败'
    });
  } finally {
    connection.release();
  }
});

// 查询某个用户的申诉记录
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
         a.id,
         a.reservation_id,
         a.appeal_type,
         a.reason,
         a.status,
         a.admin_remark,
         DATE_FORMAT(a.created_at, '%Y-%m-%d %H:%i:%s') AS created_at,
         DATE_FORMAT(a.reviewed_at, '%Y-%m-%d %H:%i:%s') AS reviewed_at
       FROM appeals a
       WHERE a.user_id = ?
       ORDER BY a.created_at DESC`,
      [userId]
    );

    res.json({
      code: 200,
      message: '申诉记录查询成功',
      data: rows
    });

  } catch (error) {
    console.error('查询申诉记录失败：', error.message);

    res.status(500).json({
      code: 500,
      message: '查询申诉记录失败'
    });
  }
});

// 管理员查询待审核申诉
router.get('/pending', async (req, res) => {
  const adminId = Number(req.query.adminId);

  if (!Number.isInteger(adminId) || adminId <= 0) {
    return res.status(400).json({
      code: 400,
      message: '请提供管理员ID'
    });
  }

  try {
    const [admins] = await pool.query(
      `SELECT id
       FROM users
       WHERE id = ?
         AND role = 'college_admin'`,
      [adminId]
    );

    if (admins.length === 0) {
      return res.status(403).json({
        code: 403,
        message: '只有学院管理员可以查看待审核申诉'
      });
    }

    const [rows] = await pool.query(
      `SELECT
         a.id,
         a.reservation_id,
         a.user_id,
         u.name AS user_name,
         a.appeal_type,
         a.reason,
         a.status,
         DATE_FORMAT(a.created_at, '%Y-%m-%d %H:%i:%s') AS created_at
       FROM appeals a
       JOIN users u ON a.user_id = u.id
       WHERE a.status = 'pending'
       ORDER BY a.created_at ASC`
    );

    res.json({
      code: 200,
      message: '待审核申诉查询成功',
      data: rows
    });

  } catch (error) {
    console.error('查询待审核申诉失败：', error.message);

    res.status(500).json({
      code: 500,
      message: '查询待审核申诉失败'
    });
  }
});

// 管理员审核申诉
router.put('/:id/review', async (req, res) => {
  const appealId = Number(req.params.id);
  const body = req.body || {};
  const { adminId, decision, adminRemark } = body;

  if (!Number.isInteger(appealId) || appealId <= 0) {
    return res.status(400).json({
      code: 400,
      message: '申诉ID不正确'
    });
  }

  if (!Number.isInteger(Number(adminId)) || Number(adminId) <= 0) {
    return res.status(400).json({
      code: 400,
      message: '管理员ID不正确'
    });
  }

  if (!['approved', 'rejected'].includes(decision)) {
    return res.status(400).json({
      code: 400,
      message: '审核结果只能是 approved 或 rejected'
    });
  }

  if (
    adminRemark !== undefined &&
    (typeof adminRemark !== 'string' || adminRemark.length > 1000)
  ) {
    return res.status(400).json({
      code: 400,
      message: '审核备注不能超过1000字'
    });
  }

  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [admins] = await connection.query(
      `SELECT id
       FROM users
       WHERE id = ?
         AND role = 'college_admin'
       FOR UPDATE`,
      [Number(adminId)]
    );

    if (admins.length === 0) {
      await connection.rollback();
      return res.status(403).json({
        code: 403,
        message: '只有学院管理员可以审核申诉'
      });
    }

    const [appeals] = await connection.query(
      `SELECT *
       FROM appeals
       WHERE id = ?
       FOR UPDATE`,
      [appealId]
    );

    if (appeals.length === 0) {
      await connection.rollback();
      return res.status(404).json({
        code: 404,
        message: '申诉记录不存在'
      });
    }

    const appeal = appeals[0];

    if (appeal.status !== 'pending') {
      await connection.rollback();
      return res.status(409).json({
        code: 409,
        message: '该申诉已经审核，不能重复处理'
      });
    }

    if (decision === 'approved' && appeal.appeal_type === 'no_show_appeal') {
      // 锁定对应爽约预约
      const [reservations] = await connection.query(
        `SELECT id, user_id, status
         FROM reservations
         WHERE id = ?
         FOR UPDATE`,
        [appeal.reservation_id]
      );

      if (
        reservations.length === 0 ||
        reservations[0].status !== 'no_show'
      ) {
        await connection.rollback();
        return res.status(409).json({
          code: 409,
          message: '对应爽约记录状态异常，无法批准申诉'
        });
      }

      // 锁定用户记录
      const [users] = await connection.query(
        `SELECT id
         FROM users
         WHERE id = ?
         FOR UPDATE`,
        [appeal.user_id]
      );

      if (users.length === 0) {
        await connection.rollback();
        return res.status(404).json({
          code: 404,
          message: '申诉用户不存在'
        });
      }

      // 撤销这次爽约对累计次数与信用分的影响（信用分回补 5，最高 100）
      await connection.query(
        `UPDATE users
         SET no_show_count = GREATEST(no_show_count - 1, 0),
             credit_score = LEAST(credit_score + 5, 100)
         WHERE id = ?`,
        [appeal.user_id]
      );
    }

    // 更新申诉审核结果
    await connection.query(
      `UPDATE appeals
       SET status = ?,
           admin_remark = ?,
           reviewed_at = NOW()
       WHERE id = ?`,
      [
        decision,
        adminRemark ? adminRemark.trim() : null,
        appealId
      ]
    );

    // 如果批准爽约申诉，重新计算最近7天有效爽约次数
    if (decision === 'approved' && appeal.appeal_type === 'no_show_appeal') {
      const [countRows] = await connection.query(
        `SELECT COUNT(*) AS total
         FROM reservations r
         WHERE r.user_id = ?
           AND r.status = 'no_show'
           AND r.start_time >= DATE_SUB(NOW(), INTERVAL 7 DAY)
           AND r.start_time <= NOW()
           AND NOT EXISTS (
             SELECT 1
             FROM appeals a
             WHERE a.reservation_id = r.id
               AND a.appeal_type = 'no_show_appeal'
               AND a.status = 'approved'
           )`,
        [appeal.user_id]
      );

      const validNoShowCount = Number(countRows[0].total);

      // 有效爽约次数不足2次，解除本规则产生的停权
      if (validNoShowCount < 2) {
        await connection.query(
          `UPDATE users
           SET suspended_until = NULL
           WHERE id = ?
             AND suspended_until > NOW()`,
          [appeal.user_id]
        );
      }
    }

    await connection.commit();

    res.json({
      code: 200,
      message: decision === 'approved' ? '申诉已批准' : '申诉已驳回',
      data: {
        appealId,
        status: decision
      }
    });

  } catch (error) {
    await connection.rollback();
    console.error('审核申诉失败：', error.message);

    res.status(500).json({
      code: 500,
      message: '审核申诉失败'
    });
  } finally {
    connection.release();
  }
});

module.exports = router;
