
const express = require('express');
const router = express.Router();
const pool = require('../config/db');

// 获取全部可用场地
router.get('/', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT
        id,
        name,
        location,
        description,
        capacity,
        open_time,
        close_time,
        status
      FROM venues
      WHERE status = 'available'
      ORDER BY id ASC`
    );

    res.json({
      code: 200,
      message: '场地列表获取成功',
      data: rows
    });
  } catch (error) {
    console.error('获取场地列表失败：', error.message);

    res.status(500).json({
      code: 500,
      message: '获取场地列表失败'
    });
  }
});

module.exports = router;
