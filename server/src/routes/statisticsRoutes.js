const express = require('express');
const router = express.Router();
const pool = require('../config/db');

// 管理员权限检查
async function checkAdmin(adminId) {
  if (!adminId) return false;

  const [rows] = await pool.query(
    'SELECT id FROM users WHERE id = ? AND role = ?',
    [adminId, 'college_admin']
  );

  return rows.length > 0;
}

// 1. 预约总体统计
router.get('/overview', async (req, res) => {
  try {
    const { adminId } = req.query;

    if (!(await checkAdmin(adminId))) {
      return res.status(403).json({
        code: 403,
        message: '无权查看统计数据'
      });
    }

    const [rows] = await pool.query(`
      SELECT
        COUNT(*) AS totalReservations,
        CAST(COALESCE(SUM(status = 'confirmed'), 0) AS UNSIGNED) AS confirmedCount,
        CAST(COALESCE(SUM(status = 'checked_in'), 0) AS UNSIGNED) AS checkedInCount,
        CAST(COALESCE(SUM(status = 'completed'), 0) AS UNSIGNED) AS completedCount,
        CAST(COALESCE(SUM(status = 'cancelled'), 0) AS UNSIGNED) AS cancelledCount,
        CAST(COALESCE(SUM(status = 'no_show'), 0) AS UNSIGNED) AS noShowCount,
        CAST(COALESCE(SUM(status = 'expired'), 0) AS UNSIGNED) AS expiredCount
      FROM reservations
    `);

    const [userRows] = await pool.query(`
      SELECT COUNT(*) AS totalUsers
      FROM users
      WHERE role = 'student'
    `);

    const [venueRows] = await pool.query(`
      SELECT COUNT(*) AS totalVenues
      FROM venues
    `);

    res.json({
      code: 200,
      message: '预约总体统计成功',
      data: {
        ...rows[0],
        totalUsers: userRows[0].totalUsers,
        totalVenues: venueRows[0].totalVenues
      }
    });
  } catch (error) {
    console.error('预约总体统计失败：', error);
    res.status(500).json({
      code: 500,
      message: '服务器内部错误'
    });
  }
});

// 2. 各场地预约统计
router.get('/venues', async (req, res) => {
  try {
    const { adminId } = req.query;

    if (!(await checkAdmin(adminId))) {
      return res.status(403).json({
        code: 403,
        message: '无权查看统计数据'
      });
    }

    const [rows] = await pool.query(`
      SELECT
        v.id AS venueId,
        v.name AS venueName,
        v.status AS venueStatus,
        COUNT(r.id) AS totalReservations,
        CAST(COALESCE(SUM(r.status = 'completed'), 0) AS UNSIGNED) AS completedCount,
        CAST(COALESCE(SUM(r.status = 'cancelled'), 0) AS UNSIGNED) AS cancelledCount,
        CAST(COALESCE(SUM(r.status = 'no_show'), 0) AS UNSIGNED) AS noShowCount
      FROM venues v
      LEFT JOIN reservations r ON v.id = r.venue_id
      GROUP BY v.id, v.name, v.status
      ORDER BY totalReservations DESC
    `);

    res.json({
      code: 200,
      message: '场地统计成功',
      data: rows
    });
  } catch (error) {
    console.error('场地统计失败：', error);
    res.status(500).json({
      code: 500,
      message: '服务器内部错误'
    });
  }
});

// 3. 最近七天每日预约趋势
router.get('/daily', async (req, res) => {
  try {
    const { adminId } = req.query;

    if (!(await checkAdmin(adminId))) {
      return res.status(403).json({
        code: 403,
        message: '无权查看统计数据'
      });
    }

    const [rows] = await pool.query(`
      SELECT
        DATE_FORMAT(created_at, '%Y-%m-%d') AS date,
        COUNT(*) AS totalReservations,
        CAST(COALESCE(SUM(status = 'completed'), 0) AS UNSIGNED) AS completedCount,
        CAST(COALESCE(SUM(status = 'cancelled'), 0) AS UNSIGNED) AS cancelledCount,
        CAST(COALESCE(SUM(status = 'no_show'), 0) AS UNSIGNED) AS noShowCount
      FROM reservations
      WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL 6 DAY)
        AND created_at < DATE_ADD(CURDATE(), INTERVAL 1 DAY)
      GROUP BY DATE_FORMAT(created_at, '%Y-%m-%d')
      ORDER BY date ASC
    `);

    res.json({
      code: 200,
      message: '每日预约趋势统计成功',
      data: rows
    });
  } catch (error) {
    console.error('每日预约趋势统计失败：', error);
    res.status(500).json({
      code: 500,
      message: '服务器内部错误'
    });
  }
});

module.exports = router;