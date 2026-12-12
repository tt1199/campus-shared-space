// 数据库增量迁移（幂等）
//
// 作用：为已存在的库补齐后来新增的列/表，方便"老库升级"而不必删库重建。
// 全新安装直接执行 database/schema.sql 即可，无需运行本脚本。
//
// 运行：npm run migrate

require('dotenv').config();
const pool = require('../src/config/db');

async function columnExists(table, column) {
  const [rows] = await pool.query(
    `SELECT 1 FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ? LIMIT 1`,
    [process.env.DB_NAME, table, column]
  );

  return rows.length > 0;
}

async function tableExists(table) {
  const [rows] = await pool.query(
    `SELECT 1 FROM information_schema.TABLES
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? LIMIT 1`,
    [process.env.DB_NAME, table]
  );

  return rows.length > 0;
}

async function addColumn(table, column, definition) {
  if (await columnExists(table, column)) {
    console.log(`[skip] ${table}.${column} 已存在`);
    return;
  }

  await pool.query(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  console.log(`[ok]   已新增 ${table}.${column}`);
}

async function main() {
  // 001 预约人数
  await addColumn('reservations', 'people', 'INT NULL AFTER end_time');

  // 002 登录密码（管理后台）
  await addColumn('users', 'password_hash', 'VARCHAR(255) NULL AFTER phone');

  // 003 场地图片（只存 URL）
  await addColumn('venues', 'image_url', 'VARCHAR(500) NULL AFTER description');

  // 004 时段规则表
  if (await tableExists('time_slot_rules')) {
    console.log('[skip] time_slot_rules 已存在');
  } else {
    await pool.query(`
      CREATE TABLE time_slot_rules (
        id BIGINT PRIMARY KEY AUTO_INCREMENT,
        name VARCHAR(50) NOT NULL,
        start_time TIME NOT NULL,
        end_time TIME NOT NULL,
        min_duration INT NOT NULL DEFAULT 20,
        max_duration INT NOT NULL DEFAULT 180,
        enabled TINYINT(1) NOT NULL DEFAULT 1,
        note VARCHAR(255),
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
          ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_slot_enabled (enabled)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    console.log('[ok]   已创建 time_slot_rules');
  }

  console.log('迁移完成');
}

main()
  .catch((error) => {
    console.error('迁移失败：', error.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
