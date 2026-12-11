// 用户与信用分相关接口
//
// 前端「信用分」页面需要展示：当前信用分、爽约累计次数、停权状态，
// 以及导致扣分的真实记录（爽约 / 取消）。这些都来自数据库，不能写死。

const express = require('express');
const router = express.Router();
const pool = require('../config/db');

// 根据信用分给出等级文案（后端统一口径，避免前后端算出不同结果）
function creditLevel(score) {
  if (score >= 90) return '信用优秀';
  if (score >= 70) return '信用良好';
  if (score >= 50) return '信用一般';
  return '信用较差';
}

// GET /api/users/:userId —— 用户基本信息 + 信用分
router.get('/:userId', async (req, res) => {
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
         id,
         name,
         student_no,
         role,
         credit_score,
         no_show_count,
         DATE_FORMAT(suspended_until, '%Y-%m-%d %H:%i:%s') AS suspended_until
       FROM users
       WHERE id = ?`,
      [userId]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        code: 404,
        message: '用户不存在'
      });
    }

    const user = rows[0];

    // 停权是否仍然有效，由数据库时间比较得出，避免客户端时钟不准
    const [suspendedRows] = await pool.query(
      `SELECT (suspended_until IS NOT NULL AND suspended_until > NOW()) AS is_suspended
       FROM users WHERE id = ?`,
      [userId]
    );

    // 最近 30 天内扣过分的记录：爽约与主动取消
    const [records] = await pool.query(
      `SELECT
         r.id,
         r.reservation_no,
         v.name AS venue_name,
         DATE_FORMAT(r.start_time, '%Y-%m-%d %H:%i:%s') AS start_time,
         r.status
       FROM reservations r
       INNER JOIN venues v ON r.venue_id = v.id
       WHERE r.user_id = ?
         AND r.status IN ('no_show', 'cancelled')
         AND r.start_time >= DATE_SUB(NOW(), INTERVAL 30 DAY)
       ORDER BY r.start_time DESC
       LIMIT 20`,
      [userId]
    );

    const score = Number(user.credit_score);

    res.json({
      code: 200,
      message: '用户信息获取成功',
      data: {
        id: user.id,
        name: user.name,
        studentNo: user.student_no,
        role: user.role,
        creditScore: score,
        creditLevel: creditLevel(score),
        noShowCount: Number(user.no_show_count),
        suspendedUntil: user.suspended_until,
        isSuspended: Number(suspendedRows[0].is_suspended) === 1,
        records: records.map((item) => ({
          id: item.id,
          reservationNo: item.reservation_no,
          venueName: item.venue_name,
          startTime: item.start_time,
          status: item.status,
          statusText: item.status === 'no_show' ? '爽约' : '已取消'
        }))
      }
    });

  } catch (error) {
    console.error('查询用户信息失败：', error.message);

    res.status(500).json({
      code: 500,
      message: '查询用户信息失败'
    });
  }
});

module.exports = router;
