// 登录相关接口

const express = require('express');
const pool = require('../config/db');
const { verifyPassword, signToken } = require('../utils/auth');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

// POST /api/auth/login
// body: { account, password }
//  account 可以是学号/工号（student_no），也允许用手机号
router.post('/login', async (req, res) => {
  const body = req.body || {};
  const account = String(body.account || '').trim();
  const password = String(body.password || '');

  if (!account || !password) {
    return res.status(400).json({
      code: 400,
      message: '请输入账号和密码'
    });
  }

  try {
    const [rows] = await pool.query(
      `SELECT id, name, student_no, role, password_hash, credit_score, no_show_count
         FROM users
        WHERE student_no = ? OR phone = ?
        LIMIT 1`,
      [account, account]
    );

    if (rows.length === 0) {
      return res.status(401).json({ code: 401, message: '账号或密码不正确' });
    }

    const user = rows[0];

    if (!user.password_hash) {
      return res.status(401).json({
        code: 401,
        message: '该账号尚未设置密码，请先执行 npm run seed:accounts'
      });
    }

    if (!verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ code: 401, message: '账号或密码不正确' });
    }

    const token = signToken({ uid: Number(user.id), role: user.role });

    res.json({
      code: 200,
      message: '登录成功',
      data: {
        token,
        user: {
          id: user.id,
          name: user.name,
          studentNo: user.student_no,
          role: user.role,
          creditScore: Number(user.credit_score),
          noShowCount: Number(user.no_show_count)
        }
      }
    });

  } catch (error) {
    console.error('登录失败：', error.message);
    res.status(500).json({ code: 500, message: '登录失败，请稍后重试' });
  }
});

// GET /api/auth/me —— 用令牌换当前用户，前端刷新页面时校验登录态
router.get('/me', requireAuth, async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT id, name, student_no, role, credit_score, no_show_count,
              DATE_FORMAT(suspended_until, '%Y-%m-%d %H:%i:%s') AS suspended_until
         FROM users WHERE id = ?`,
      [req.user.id]
    );

    const user = rows[0];

    res.json({
      code: 200,
      message: '获取当前用户成功',
      data: {
        id: user.id,
        name: user.name,
        studentNo: user.student_no,
        role: user.role,
        creditScore: Number(user.credit_score),
        noShowCount: Number(user.no_show_count),
        suspendedUntil: user.suspended_until
      }
    });
  } catch (error) {
    console.error('获取当前用户失败：', error.message);
    res.status(500).json({ code: 500, message: '获取当前用户失败' });
  }
});

module.exports = router;
