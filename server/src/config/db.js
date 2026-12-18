
const mysql = require('mysql2/promise');
const fs = require('fs');
const path = require('path');

require('dotenv').config();

// 是否启用 TLS：本地 MySQL 默认关闭，TiDB Cloud 需要开启
const sslEnabled =
  String(process.env.DB_SSL || 'false').toLowerCase() === 'true';

// CA 证书路径，默认指向 server/certs/isrgrootx1.pem
const caPath = path.resolve(
  __dirname,
  '../..',
  process.env.DB_SSL_CA || 'certs/isrgrootx1.pem'
);

// 只有启用 TLS 时才读取证书
let sslConfig;

if (sslEnabled) {
  if (!fs.existsSync(caPath)) {
    throw new Error(`数据库 CA 证书不存在：${caPath}`);
  }

  sslConfig = {
    ca: fs.readFileSync(caPath, 'utf8'),
    rejectUnauthorized: true
  };
}

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,

  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,

  ...(sslEnabled ? { ssl: sslConfig } : {})
});

module.exports = pool;
