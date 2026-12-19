// 从零验证建库脚本（不影响正式库）
//
// 作用：创建一个临时库，按顺序执行 database/schema.sql 与 database/seed.sql，
//      校验表数量与演示数据，最后删掉临时库。
// 用途：交付/答辩前确认"别人拿到仓库能一键建库"。
//
// 运行：npm run verify:db

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');

const TEMP_DB = 'zhiyue_verify_tmp';
const SQL_DIR = path.join(__dirname, '../../database');

function useTemp(sql) {
  // schema.sql / seed.sql 里写的是 USE zhiyue;，验证时改到临时库
  return sql.replace(/USE\s+`?zhiyue`?\s*;/i, `USE \`${TEMP_DB}\`;`);
}

async function main() {
  const schema = useTemp(fs.readFileSync(path.join(SQL_DIR, 'schema.sql'), 'utf8'));
  const seed = useTemp(fs.readFileSync(path.join(SQL_DIR, 'seed.sql'), 'utf8'));

  const sslEnabled = String(process.env.DB_SSL || 'false').toLowerCase() === 'true';
  const caPath = path.resolve(__dirname, '..', process.env.DB_SSL_CA || 'certs/isrgrootx1.pem');

  const conn = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    multipleStatements: true,
    ...(sslEnabled
      ? { ssl: { ca: fs.readFileSync(caPath, 'utf8'), rejectUnauthorized: true } }
      : {})
  });

  try {
    await conn.query(`DROP DATABASE IF EXISTS \`${TEMP_DB}\``);
    await conn.query(`CREATE DATABASE \`${TEMP_DB}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`);
    await conn.query(schema);
    console.log('[ok]   schema.sql 执行成功');

    await conn.query(seed);
    console.log('[ok]   seed.sql 执行成功');

    await conn.query(`USE \`${TEMP_DB}\``);

    const [tables] = await conn.query('SHOW TABLES');
    const [counts] = await conn.query(
      `SELECT
         (SELECT COUNT(*) FROM users)        AS users,
         (SELECT COUNT(*) FROM venues)       AS venues,
         (SELECT COUNT(*) FROM reservations) AS reservations,
         (SELECT COUNT(*) FROM check_ins)    AS checkIns,
         (SELECT COUNT(*) FROM appeals)      AS appeals`
    );

    // 必须存在的关键列/表（后加的字段都靠迁移或 schema.sql 提供）
    const requiredColumns = [
      ['reservations', 'people'],
      ['users', 'password_hash'],
      ['venues', 'image_url']
    ];

    const missing = [];

    for (const [table, column] of requiredColumns) {
      const [cols] = await conn.query(
        `SELECT COLUMN_NAME FROM information_schema.COLUMNS
          WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
        [TEMP_DB, table, column]
      );

      if (cols.length !== 1) missing.push(`${table}.${column}`);
    }

    const [slotTable] = await conn.query(
      `SELECT 1 FROM information_schema.TABLES
        WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'time_slot_rules'`,
      [TEMP_DB]
    );

    console.log(`[ok]   表数量：${tables.length}`);
    console.log(`[ok]   演示数据：${JSON.stringify(counts[0])}`);
    console.log(`[${missing.length === 0 ? 'ok' : 'FAIL'}]   关键列${missing.length ? '缺失：' + missing.join(', ') : '齐全（people / password_hash / image_url）'}`);
    console.log(`[${slotTable.length === 1 ? 'ok' : 'FAIL'}]   time_slot_rules 表${slotTable.length === 1 ? '存在' : '缺失'}`);

    if (tables.length !== 6 || missing.length > 0 || slotTable.length !== 1 ||
        Number(counts[0].reservations) === 0) {
      process.exitCode = 1;
      console.log('验证未通过');
    } else {
      console.log('验证通过：schema.sql + seed.sql 可从零建库（6 张表）');
    }
  } finally {
    await conn.query(`DROP DATABASE IF EXISTS \`${TEMP_DB}\``);
    await conn.end();
  }
}

main().catch((error) => {
  console.error('验证失败：', error.message);
  process.exitCode = 1;
});
