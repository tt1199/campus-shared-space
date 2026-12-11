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

  const conn = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    multipleStatements: true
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
    const [cols] = await conn.query(
      `SELECT COLUMN_NAME FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'reservations' AND COLUMN_NAME = 'people'`,
      [TEMP_DB]
    );

    console.log(`[ok]   表数量：${tables.length}`);
    console.log(`[ok]   演示数据：${JSON.stringify(counts[0])}`);
    console.log(`[${cols.length === 1 ? 'ok' : 'FAIL'}]   reservations.people 列${cols.length === 1 ? '存在' : '缺失'}`);

    if (tables.length !== 5 || cols.length !== 1 || Number(counts[0].reservations) === 0) {
      process.exitCode = 1;
      console.log('验证未通过');
    } else {
      console.log('验证通过：schema.sql + seed.sql 可从零建库');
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
