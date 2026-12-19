// 导出数据库（结构 + 数据）为 SQL 文件
//
// 用法：
//   npm run export:db -- ../database/zhiyue_export_20261220.sql
//   npm run export:db                         # 默认写入 database/ 下带时间戳的文件
//
// 说明：连接参数来自 .env；云数据库（TiDB Cloud）会自动启用 TLS（DB_SSL=true）。
// 导出内容包括 6 张表的建表语句与 INSERT 数据，不含视图/存储过程。

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');

const SERVER_DIR = path.resolve(__dirname, '..');
const outArg = process.argv[2];

async function main() {
  const sslEnabled = String(process.env.DB_SSL || 'false').toLowerCase() === 'true';
  const caPath = path.resolve(SERVER_DIR, process.env.DB_SSL_CA || 'certs/isrgrootx1.pem');

  const connection = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    dateStrings: true,
    multipleStatements: true,
    ...(sslEnabled
      ? { ssl: { ca: fs.readFileSync(caPath, 'utf8'), rejectUnauthorized: true } }
      : {})
  });

  const [tableRows] = await connection.query('SHOW TABLES');
  const tables = tableRows.map((row) => Object.values(row)[0]);

  const parts = [];
  parts.push('-- 智约（zhiyue）数据库导出');
  parts.push(`-- 导出时间：${new Date().toLocaleString('zh-CN')}`);
  parts.push('-- 说明：包含表结构与数据；导入前请先创建数据库 zhiyue');
  parts.push('');
  parts.push('SET NAMES utf8mb4;');
  parts.push('SET FOREIGN_KEY_CHECKS = 0;');
  parts.push('');

  for (const table of tables) {
    const [createRows] = await connection.query(`SHOW CREATE TABLE \`${table}\``);
    const createSql = createRows[0]['Create Table'];

    parts.push(`-- ----------------------------`);
    parts.push(`-- Table structure for ${table}`);
    parts.push(`-- ----------------------------`);
    parts.push(`DROP TABLE IF EXISTS \`${table}\`;`);
    parts.push(createSql + ';');
    parts.push('');

    const [rows] = await connection.query(`SELECT * FROM \`${table}\``);

    if (rows.length > 0) {
      parts.push(`-- ----------------------------`);
      parts.push(`-- Records of ${table}（${rows.length} 条）`);
      parts.push(`-- ----------------------------`);
      const columns = Object.keys(rows[0]);
      const columnList = columns.map((c) => `\`${c}\``).join(', ');

      for (const row of rows) {
        const values = columns
          .map((col) => {
            const v = row[col];
            if (v === null || v === undefined) return 'NULL';
            return connection.escape(v);
          })
          .join(', ');
        parts.push(`INSERT INTO \`${table}\` (${columnList}) VALUES (${values});`);
      }
      parts.push('');
    }
  }

  parts.push('SET FOREIGN_KEY_CHECKS = 1;');
  parts.push('');

  const defaultName = `zhiyue_export_${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12)}.sql`;
  const outPath = outArg
    ? path.resolve(process.cwd(), outArg)
    : path.join(SERVER_DIR, '..', 'database', defaultName);

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, parts.join('\n'), 'utf8');

  const counts = [];
  for (const table of tables) {
    const [rows] = await connection.query(`SELECT COUNT(*) AS n FROM \`${table}\``);
    counts.push(`${table}=${rows[0].n}`);
  }

  console.log(`[ok] 已导出 ${tables.length} 张表：${counts.join(', ')}`);
  console.log(`[ok] 文件：${outPath}（${(fs.statSync(outPath).size / 1024).toFixed(1)} KB）`);

  await connection.end();
}

main().catch((error) => {
  console.error('导出失败：', error.message);
  process.exit(1);
});
