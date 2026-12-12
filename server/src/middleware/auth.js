// 认证中间件：解析 Bearer 令牌并把用户挂到 req.user 上

const pool = require('../config/db');
const { verifyToken } = require('../utils/auth');

function readToken(req) {
  const header = req.headers.authorization || '';

  if (header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }

  // 兼容小程序 wx.downloadFile 之类不能自定义头的场景
  if (req.query && req.query.token) {
    return String(req.query.token);
  }

  return null;
}

async function requireAuth(req, res, next) {
  const payload = verifyToken(readToken(req));

  if (!payload || !payload.uid) {
    return res.status(401).json({
      code: 401,
      message: '未登录或登录已过期，请重新登录'
    });
  }

  try {
    const [rows] = await pool.query(
      'SELECT id, name, student_no, role FROM users WHERE id = ?',
      [payload.uid]
    );

    if (rows.length === 0) {
      return res.status(401).json({
        code: 401,
        message: '用户不存在或已被删除'
      });
    }

    req.user = rows[0];
    next();
  } catch (error) {
    console.error('鉴权查询失败：', error.message);
    res.status(500).json({ code: 500, message: '鉴权失败' });
  }
}

// 角色限制：requireRole('college_admin') 或 requireRole('college_admin','venue_admin')
function requireRole(...roles) {
  return function roleGuard(req, res, next) {
    if (!req.user) {
      return res.status(401).json({ code: 401, message: '未登录' });
    }

    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        code: 403,
        message: '当前角色无权访问该功能'
      });
    }

    next();
  };
}

module.exports = {
  requireAuth,
  requireRole
};
