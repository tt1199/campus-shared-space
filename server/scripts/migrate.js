// 数据库增量迁移（幂等）
//
// 作用：为已存在的库补齐后来新增的列，方便"老库升级"而不必删库重建。
// 全新安装直接执行 database/schema.sql 即可，无需运行本脚本。
//
// 运行：npm run migrate

require('dotenv').config();
const pool = require('../src/config/db');

async function columnExists(table, column) {
  const [rows] = await pool.query(
    `SELECT 1
       FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = ?
        AND TABLE_NAME = ?
        AND COLUMN_NAME = ?
      LIMIT 1`,
    [process.env.DB_NAME, table, column]
  );

  return rows.length > 0;
}

async function main() {
  // 001：预约人数
  if (await columnExists('reservations', 'people')) {
    console.log('[skip] reservations.people 已存在');
  } else {
    await pool.query(
      'ALTER TABLE reservations ADD COLUMN people INT NULL AFTER end_time'
    );
    console.log('[ok]   已新增 reservations.people');
  }

  console.log('迁移完成');
}

main()
  .catch((error) => {
    console.error('迁移失败：', error.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
