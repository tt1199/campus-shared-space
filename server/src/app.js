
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

// ==================== 中间件 ====================
app.use(cors());
app.use(express.json());

// ==================== 首页 ====================
app.get('/', (req, res) => {
  res.json({
    code: 200,
    message: '智约校园共享空间预约平台后端运行成功'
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
      database: rows[0].result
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
app.use('/api/venues', venueRoutes);
app.use('/api/users', userRoutes);
app.use('/api/reservations', reservationRoutes);
app.use('/api/checkins', checkinRoutes);
app.use('/api/appeals', appealRoutes);
app.use('/api/statistics', statisticsRoutes);

// AI路由只挂载一次
app.use('/api/ai', aiRoutes);

// ==================== 404处理 ====================
app.use((req, res) => {
  res.status(404).json({
    code: 404,
    message: `接口不存在：${req.method} ${req.originalUrl}`
  });
});

// ==================== 启动服务 ====================
const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`智约后端服务已启动：http://localhost:${PORT}`);

  // 启动时先执行一次爽约检查
  processNoShowReservations().catch(console.error);

  // 每分钟自动检查一次
  setInterval(() => {
    processNoShowReservations().catch(console.error);
  }, 60 * 1000);
});
