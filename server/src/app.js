
const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');
require('dotenv').config();

const {
  processNoShowReservations
} = require('./services/noShowService');

const app = express();

// ==================== 引入路由 ====================
const venueRoutes = require('./routes/venueRoutes');
const userRoutes = require('./routes/userRoutes');
const reservationRoutes = require('./routes/reservationRoutes');
const checkinRoutes = require('./routes/checkinRoutes');
const appealRoutes = require('./routes/appealRoutes');
const statisticsRoutes = require('./routes/statisticsRoutes');
const aiRoutes = require('./routes/aiRoutes');
const authRoutes = require('./routes/authRoutes');
const adminRoutes = require('./routes/adminRoutes');
const uploadRoutes = require('./routes/uploadRoutes');

// ==================== 中间件 ====================
// 管理后台线上与后端同域，CORS 主要给本地开发和真机调试用
app.use(cors());

// 图片以 base64 提交，默认 100kb 不够用，放宽到 6MB（服务端还会再校验 5MB 上限）
app.use(express.json({ limit: '6mb' }));

// ==================== 接口信息（放在 /api 下，不能占用 /） ====================
// 注意：根路径 / 由管理后台静态资源与 SPA 兜底处理，
// 如果这里再注册 app.get('/')，会把管理后台首页挡掉（返回 JSON 而不是页面）。
app.get('/api/info', (req, res) => {
  res.json({
    code: 200,
    message: '智约校园共享空间预约平台后端运行成功',
    admin: '/',
    health: '/api/health'
  });
});

// ==================== 数据库健康检查 ====================
app.get('/api/health', async (req, res) => {
  try {
    const pool = require('./config/db');
    const [rows] = await pool.query('SELECT 1 AS result');

    res.json({
      code: 200,
      message: '后端和数据库连接正常',
      database: rows[0].result,
      storageDriver: require('./storage').driverName,
      nodeEnv: process.env.NODE_ENV || 'development'
    });
  } catch (error) {
    console.error('数据库连接失败：', error.message);

    res.status(500).json({
      code: 500,
      message: '数据库连接失败，请检查配置'
    });
  }
});

// ==================== 注册路由 ====================
app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/uploads', uploadRoutes);

app.use('/api/venues', venueRoutes);
app.use('/api/users', userRoutes);
app.use('/api/reservations', reservationRoutes);
app.use('/api/checkins', checkinRoutes);
app.use('/api/appeals', appealRoutes);
app.use('/api/statistics', statisticsRoutes);

// AI路由只挂载一次
app.use('/api/ai', aiRoutes);

// ==================== 静态资源 ====================
// 本地存储驱动的图片目录
const uploadsDir = require('./storage').localDir;
fs.mkdirSync(uploadsDir, { recursive: true });
app.use('/uploads', express.static(uploadsDir, { maxAge: '7d', fallthrough: true }));

// 管理后台单页应用（开发/单机演示时由 Express 直接托管；
// 生产环境按 deploy/nginx.conf 由 Nginx 托管，二者行为一致）
const ADMIN_DIR = path.join(__dirname, '../../admin');
const ADMIN_INDEX = path.join(ADMIN_DIR, 'index.html');

if (fs.existsSync(ADMIN_INDEX)) {
  app.use(express.static(ADMIN_DIR, { index: false }));

  // SPA 兜底：非 /api、非 /uploads 的 GET 请求一律返回 index.html，
  // 这样 /reservations 这类前端子路由刷新也不会 404
  app.use((req, res, next) => {
    if (req.method !== 'GET') return next();
    if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) return next();
    res.sendFile(ADMIN_INDEX);
  });
}

// ==================== 404处理 ====================
app.use((req, res) => {
  res.status(404).json({
    code: 404,
    message: `接口不存在：${req.method} ${req.originalUrl}`
  });
});

// ==================== 全局错误处理 ====================
// 必须放在所有路由之后：未捕获异常返回 JSON，而不是默认的 HTML 堆栈
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);

  const isJsonParseError = error.type === 'entity.parse.failed';

  console.error('未处理异常：', error.message);

  res.status(isJsonParseError ? 400 : 500).json({
    code: isJsonParseError ? 400 : 500,
    message: isJsonParseError ? '请求体不是合法的 JSON' : '服务器内部错误'
  });
});

// ==================== 启动服务 ====================
const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`智约后端服务已启动：http://localhost:${PORT}`);
  console.log(`存储驱动：${require('./storage').driverName}，管理后台：${fs.existsSync(ADMIN_INDEX) ? ADMIN_DIR : '(未找到 admin/ 目录)'}`);

  // 启动时先执行一次爽约检查
  processNoShowReservations().catch(console.error);

  // 每分钟自动检查一次
  setInterval(() => {
    processNoShowReservations().catch(console.error);
  }, 60 * 1000);
});
