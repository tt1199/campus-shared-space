# 智约 · 数据库设计说明

> 数据库：MySQL **8.4.13**　库名：`zhiyue`　引擎：InnoDB　字符集：`utf8mb4`　排序规则：`utf8mb4_0900_ai_ci`
> 建表脚本：[`database/schema.sql`](../database/schema.sql)

---

## 一、总体结构

5 张核心业务表 + 1 张配置表，围绕"谁（users）在哪个空间（venues）的什么时段（reservations）做了什么（check_ins / appeals）"建模，`time_slot_rules` 存放后台可配置的时段规则。

```text
┌─────────┐         ┌──────────────┐         ┌─────────┐
│  users  │1       N│ reservations │N       1│ venues  │
│  用户    │────────▶│    预约       │◀────────│  场地    │
└────┬────┘         └───┬──────┬───┘         └─────────┘
     │1                  │1     │1
     │                   │      │
     │N                  │N     │1
┌────▼────┐        ┌─────▼────┐ │
│ appeals │        │ check_ins│ │  （1 条预约最多 1 条签到记录）
│  申诉    │◀───────│   签到    │ │
└─────────┘   1    └──────────┘ │
                                │
   外键：reservations.user_id → users.id
        reservations.venue_id → venues.id
        check_ins.reservation_id → reservations.id（UNIQUE）
        appeals.reservation_id → reservations.id
        appeals.user_id → users.id
```

**关系要点**

| 关系 | 基数 | 说明 |
|---|---|---|
| users → reservations | 1 : N | 一个用户可有多条预约 |
| venues → reservations | 1 : N | 一个场地可被多次预约 |
| reservations → check_ins | 1 : 1 | `reservation_id` 建 **UNIQUE**，从数据库层面杜绝重复签到 |
| reservations → appeals | 1 : N | 同一预约可先后提交不同类型/不同轮次的申诉 |
| users → appeals | 1 : N | 便于按用户查历史 |

---

## 二、表结构

### 2.1 `users` 用户表

| 字段 | 类型 | 允许空 | 默认 | 键 | 说明 |
|---|---|---|---|---|---|
| `id` | BIGINT | 否 | 自增 | PK | 用户 ID |
| `openid` | VARCHAR(100) | 是 | NULL | UNIQUE | 微信 openid，预留给登录，当前未使用 |
| `student_no` | VARCHAR(50) | 是 | NULL | UNIQUE | 学号/工号，课程演示用 `TEST001`、`ADMIN001` |
| `name` | VARCHAR(50) | 否 | — | | 姓名 |
| `phone` | VARCHAR(20) | 是 | NULL | | 手机号，也作为登录账号的备用匹配字段 |
| `password_hash` | VARCHAR(255) | 是 | NULL | | 登录密码哈希，格式 `scrypt$salt$hash`；NULL 表示未设密码（只能小程序侧使用） |
| `role` | ENUM | 否 | `student` | | 角色，见取值说明 |
| `credit_score` | INT | 否 | 100 | | 信用分，满分 100；爽约 -5（下限 0），爽约申诉通过 +5（上限 100） |
| `no_show_count` | INT | 否 | 0 | | 累计爽约次数（每次爽约 +1，申诉通过 -1） |
| `suspended_until` | DATETIME | 是 | NULL | | 停权截止时间；`NULL` 或已过期表示未停权 |
| `created_at` | DATETIME | 否 | CURRENT_TIMESTAMP | | 创建时间 |
| `updated_at` | DATETIME | 否 | CURRENT_TIMESTAMP ON UPDATE | | 更新时间 |

### 2.2 `venues` 场地表

| 字段 | 类型 | 允许空 | 默认 | 键 | 说明 |
|---|---|---|---|---|---|
| `id` | BIGINT | 否 | 自增 | PK | 场地 ID |
| `name` | VARCHAR(100) | 否 | — | | 场地名称 |
| `location` | VARCHAR(255) | 否 | — | | 位置描述 |
| `description` | TEXT | 是 | NULL | | 场地介绍，AI 推荐时会作为候选字段 |
| `image_url` | VARCHAR(500) | 是 | NULL | | 场地图片 URL（对象存储或 `/uploads/...`），**不存二进制** |
| `capacity` | INT | 否 | 1 | | 最大容纳人数，预约时用于人数上限校验 |
| `open_time` | TIME | 否 | — | | 开放时间（如 `08:00:00`） |
| `close_time` | TIME | 否 | — | | 关闭时间（如 `22:00:00`） |
| `status` | ENUM | 否 | `available` | | 场地状态，见取值说明 |
| `created_at` / `updated_at` | DATETIME | 否 | CURRENT_TIMESTAMP | | 时间戳 |

### 2.3 `reservations` 预约表（核心表）

| 字段 | 类型 | 允许空 | 默认 | 键 | 说明 |
|---|---|---|---|---|---|
| `id` | BIGINT | 否 | 自增 | PK | 预约 ID，接口与前端使用 |
| `reservation_no` | VARCHAR(50) | 否 | — | UNIQUE | 业务预约号，`ZY` + 毫秒时间戳 + 6 位随机 hex |
| `user_id` | BIGINT | 否 | — | FK/MUL | 预约人 |
| `venue_id` | BIGINT | 否 | — | FK/MUL | 场地 |
| `start_time` | DATETIME | 否 | — | | 开始时间（本地时间，无时区偏移） |
| `end_time` | DATETIME | 否 | — | | 结束时间 |
| `people` | INT | 是 | NULL | | 使用人数，创建时校验 1~100 且 ≤ 场地容量；历史数据为 NULL |
| `status` | ENUM | 否 | `confirmed` | MUL | 预约状态，见状态机 |
| `cancel_reason` | VARCHAR(500) | 是 | NULL | | 取消原因，默认 `用户主动取消` |
| `created_at` | DATETIME | 否 | CURRENT_TIMESTAMP | | 创建时间，统计按此分组 |
| `updated_at` | DATETIME | 否 | CURRENT_TIMESTAMP ON UPDATE | | 状态变化时间 |

### 2.4 `check_ins` 签到表

| 字段 | 类型 | 允许空 | 默认 | 键 | 说明 |
|---|---|---|---|---|---|
| `id` | BIGINT | 否 | 自增 | PK | 记录 ID |
| `reservation_id` | BIGINT | 否 | — | **UNIQUE**/FK | 关联预约，唯一约束保证"一约一签" |
| `check_in_time` | DATETIME | 否 | CURRENT_TIMESTAMP | MUL | 签到时间 |
| `check_in_method` | ENUM | 否 | `qr_code` | | `qr_code` / `manual`，当前演示用 `manual` |
| `result` | ENUM | 否 | `success` | | 签到结果，预留 `failed` |
| `remark` | VARCHAR(500) | 是 | NULL | | 备注 |

### 2.5 `appeals` 申诉表

| 字段 | 类型 | 允许空 | 默认 | 键 | 说明 |
|---|---|---|---|---|---|
| `id` | BIGINT | 否 | 自增 | PK | 申诉 ID |
| `reservation_id` | BIGINT | 否 | — | FK/MUL | 关联预约 |
| `user_id` | BIGINT | 否 | — | FK/MUL | 申诉人 |
| `appeal_type` | ENUM | 否 | — | | `cancel` / `no_show_appeal` |
| `reason` | VARCHAR(1000) | 否 | — | | 申诉理由 |
| `status` | ENUM | 否 | `pending` | MUL | 审核状态 |
| `admin_remark` | VARCHAR(1000) | 是 | NULL | | 管理员审核意见 |
| `created_at` | DATETIME | 否 | CURRENT_TIMESTAMP | | 提交时间 |
| `reviewed_at` | DATETIME | 是 | NULL | | 审核时间 |

---

### 2.6 `time_slot_rules` 时段规则表

| 字段 | 类型 | 允许空 | 默认 | 键 | 说明 |
|---|---|---|---|---|---|
| `id` | BIGINT | 否 | 自增 | PK | 规则 ID |
| `name` | VARCHAR(50) | 否 | — | | 规则名称，如"上午时段" |
| `start_time` | TIME | 否 | — | | 时段开始 |
| `end_time` | TIME | 否 | — | | 时段结束 |
| `min_duration` | INT | 否 | 20 | | 该时段内最短可约分钟数 |
| `max_duration` | INT | 否 | 180 | | 该时段内最长可约分钟数 |
| `enabled` | TINYINT(1) | 否 | 1 | MUL | 是否启用 |
| `note` | VARCHAR(255) | 是 | NULL | | 说明 |
| `created_at` / `updated_at` | DATETIME | 否 | CURRENT_TIMESTAMP | | 时间戳 |

> 默认 5 条：早间 08:00–10:00、上午 10:00–12:00、午间 12:00–14:00、下午 14:00–18:00、晚间 18:00–21:00。
> **当前定位**：管理端可配置与展示，预约创建的强制校验仍以 `20 分钟粒度 / 180 分钟上限 / 15 分钟间隔 / 场地开放时间`为准（见 README 已知限制 6）。

---

## 三、索引设计

实际索引（`information_schema.STATISTICS` 查询结果）：

| 表 | 索引名 | 类型 | 字段 | 用途 |
|---|---|---|---|---|
| users | PRIMARY | 聚簇 | `id` | 主键查询 |
| users | `student_no` | 唯一 | `student_no` | 学号唯一，防重复注册 |
| users | `openid` | 唯一 | `openid` | 微信登录预留 |
| venues | PRIMARY | 聚簇 | `id` | 主键 |
| venues | `idx_venue_status` | 普通 | `status` | 列表接口 `WHERE status='available'` |
| reservations | PRIMARY | 聚簇 | `id` | 详情/取消/签到按 ID 定位 |
| reservations | `reservation_no` | 唯一 | `reservation_no` | 业务号唯一，对外展示 |
| reservations | `idx_reservation_user` | 普通 | `user_id` | "我的预约"按用户查 |
| reservations | `idx_reservation_venue_time` | 联合 | `venue_id, start_time, end_time` | **冲突检测**：按场地筛时间段 |
| reservations | `idx_reservation_status_time` | 联合 | `status, start_time` | 爽约扫描 `WHERE status='confirmed' AND start_time<=...` |
| check_ins | PRIMARY | 聚簇 | `id` | 主键 |
| check_ins | `reservation_id` | **唯一** | `reservation_id` | 一约一签，数据库级兜底 |
| check_ins | `idx_checkin_time` | 普通 | `check_in_time` | 按时间段查签到 |
| appeals | PRIMARY | 聚簇 | `id` | 主键 |
| appeals | `idx_appeal_user` | 普通 | `user_id` | 查某用户的申诉 |
| appeals | `idx_appeal_status` | 普通 | `status` | 管理员查 `pending` |
| appeals | `fk_appeal_reservation` | 普通 | `reservation_id` | 外键自动索引，也用于关联查询 |
| time_slot_rules | PRIMARY | 聚簇 | `id` | 主键 |
| time_slot_rules | `idx_slot_enabled` | 普通 | `enabled` | 后台筛选启用中的规则 |

### 为什么冲突检测不建唯一索引？

一个常见（但错误的）做法是给 `(venue_id, start_time)` 建唯一索引来"防超卖"。它只能拦住**开始时间完全相同**的预约，对区间重叠无效：

```text
已有：A  10:00 ─────── 10:40
新增：B       10:20 ── 11:00     ← start_time 不同，唯一索引放行，但实际重叠
```

正确做法是用**区间重叠 + 缓冲**的 SQL 判定，并在事务内对场地行加锁：

```sql
SELECT id FROM reservations
WHERE venue_id = ?
  AND status IN ('pending', 'confirmed', 'checked_in')
  AND start_time < DATE_ADD(?, INTERVAL 15 MINUTE)   -- 新结束 + 15 分钟
  AND end_time   > DATE_SUB(?, INTERVAL 15 MINUTE)   -- 新开始 - 15 分钟
LIMIT 1;
```

15 分钟缓冲区同时实现了业务规则"相邻预约间隔不少于 15 分钟"：恰好间隔 15 分钟时 `end_time > start-15` 不成立，允许通过；间隔 10 分钟则命中冲突。

---

## 四、关键字段取值说明

### 4.1 `users.role`

| 值 | 含义 | 当前权限 |
|---|---|---|
| `student` | 学生 | 预约、取消、签到、申诉、查自己的记录 |
| `venue_admin` | 场地管理员 | 预留，未使用 |
| `college_admin` | 学院管理员 | 查看统计、查看待审申诉、审核申诉 |

> 权限靠接口内 `SELECT id FROM users WHERE id=? AND role='college_admin'` 实时校验，不在 JWT 中缓存（当前无登录体系）。

### 4.2 `venues.status`

| 值 | 含义 | 是否可预约 |
|---|---|---|
| `available` | 正常开放 | 是 |
| `maintenance` | 维护中 | 否（列表不返回，创建预约 404） |
| `disabled` | 已停用 | 否 |

### 4.3 `reservations.status`

| 值 | 含义 | 是否占用时段 | 产生方式 |
|---|---|---|---|
| `pending` | 待确认 | 是 | 预留，当前不产生 |
| `confirmed` | 已确认 | 是 | 创建预约后的默认状态 |
| `checked_in` | 已签到 | 是 | 签到成功 |
| `completed` | 已完成 | 否 | 预约结束后由人工/后续任务置位，当前未自动流转 |
| `cancelled` | 已取消 | 否 | 用户取消 |
| `expired` | 已过期 | 否 | 预留，当前不产生 |
| `no_show` | 已爽约 | 否 | 开始 15 分钟后仍未签到，由 `noShowService` 置位 |

> 冲突检测只把 `pending / confirmed / checked_in` 视为占用，因此取消或爽约后时段自动释放。

### 4.4 `check_ins.check_in_method` / `result`

| 字段 | 值 | 说明 |
|---|---|---|
| `check_in_method` | `qr_code` | 扫码签到（真实二维码未接入） |
| | `manual` | 手动/模拟签到，当前演示使用 |
| `result` | `success` | 签到成功 |
| | `failed` | 预留，失败签到 |

### 4.5 `appeals.appeal_type` / `status`

| 字段 | 值 | 说明 |
|---|---|---|
| `appeal_type` | `cancel` | 取消申诉（对应预约状态须为 `cancelled`） |
| | `no_show_appeal` | 爽约申诉（对应预约状态须为 `no_show`） |
| `status` | `pending` | 待审核 |
| | `approved` | 已通过：爽约申诉通过会回退 `no_show_count`，必要时解除停权 |
| | `rejected` | 已驳回 |

---

## 五、时间字段的处理约定（重要）

1. 所有时间字段使用 **`DATETIME`**，存**本地墙上时间**，不使用 `TIMESTAMP`（避免隐式时区换算）。
2. MySQL 会话时区为 `SYSTEM`（即本机 +08:00），`NOW()` 与业务判断一致。
3. **查询接口一律用 `DATE_FORMAT(...)` 返回字符串**，不让 `Date` 对象穿过 HTTP 边界：

   ```sql
   DATE_FORMAT(r.start_time, '%Y-%m-%d %H:%i:%s') AS start_time
   ```

   原因：mysql2 会把 `DATETIME` 转成 JS `Date`，`JSON.stringify` 再把它写成 UTC 的 `"2026-12-12T06:00:00.000Z"`；小程序端若去掉 `Z` 当本地时间用，显示会整体**少 8 小时**。
4. 需要返回 `Date` 的场景（如创建预约响应）统一走 `server/src/utils/datetime.js` 的 `toDateTimeString()`。

---

## 六、两类核心 SQL

### 6.1 爽约扫描（每分钟执行，`noShowService`）

```sql
SELECT id, user_id, start_time
FROM reservations
WHERE status = 'confirmed'
  AND start_time <= DATE_SUB(NOW(), INTERVAL 15 MINUTE)
FOR UPDATE;
```

命中后：`UPDATE ... SET status='no_show' WHERE id=? AND status='confirmed'`（用 `affectedRows` 防重复处理），再统计该用户近 7 天有效爽约（排除已批准的申诉）：

```sql
SELECT COUNT(*) AS total
FROM reservations r
WHERE r.user_id = ?
  AND r.status = 'no_show'
  AND r.start_time >= DATE_SUB(NOW(), INTERVAL 7 DAY)
  AND r.start_time <= NOW()
  AND NOT EXISTS (
    SELECT 1 FROM appeals a
    WHERE a.reservation_id = r.id
      AND a.appeal_type = 'no_show_appeal'
      AND a.status = 'approved'
  );
```

`total >= 2` 时设置 `suspended_until = NOW() + 7 天`（仅在未停权或停权已过期时覆盖，避免把更长的停权期缩短）。

### 6.2 每日预约趋势

```sql
SELECT
  DATE_FORMAT(created_at, '%Y-%m-%d') AS date,
  COUNT(*) AS totalReservations,
  CAST(COALESCE(SUM(status='completed'), 0) AS UNSIGNED) AS completedCount,
  CAST(COALESCE(SUM(status='cancelled'), 0) AS UNSIGNED) AS cancelledCount,
  CAST(COALESCE(SUM(status='no_show'),   0) AS UNSIGNED) AS noShowCount
FROM reservations
WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL 6 DAY)
  AND created_at <  DATE_ADD(CURDATE(), INTERVAL 1 DAY)
GROUP BY DATE_FORMAT(created_at, '%Y-%m-%d')
ORDER BY date ASC;
```

> 两个坑：`SELECT` 与 `GROUP BY` 必须是同一表达式，否则 `only_full_group_by` 报 1055；`SUM()` 返回 DECIMAL，需 `CAST(... AS UNSIGNED)` 才能得到 JSON 数字。

### 6.3 预约冲突检查（事务 + 当前读）

```sql
-- 先锁场地行做串行化
SELECT id, status, capacity, open_time, close_time
FROM venues WHERE id = ? FOR UPDATE;

-- 判重查询也必须走当前读
SELECT id FROM reservations
WHERE venue_id = ?
  AND status IN ('pending', 'confirmed', 'checked_in')
  AND start_time < DATE_ADD(?, INTERVAL 15 MINUTE)
  AND end_time > DATE_SUB(?, INTERVAL 15 MINUTE)
LIMIT 1 FOR UPDATE;
```

> **TiDB 读一致性**：TiDB 悲观事务默认隔离级别对外叫 RR，但普通 `SELECT` 是事务开始时的快照读，`SELECT ... FOR UPDATE` 才是当前读。只给场地行加锁、冲突查询用普通 `SELECT` 时，50 个并发请求抢同一时段曾出现 10 条成功（等于连接池上限）。冲突查询也加 `FOR UPDATE` 后，50 并发同一时段只有 1 个 201、49 个 409，数据库只有 1 条占用记录；40 并发抢两个重叠时段同样只成功 1 条。测试脚本：`server/test/concurrency-smoke.js`。

---

## 七、当前数据状态与已知取舍

| 项 | 现状 |
|---|---|
| **6 张表** | users / venues / time_slot_rules / reservations / check_ins / appeals |
| 测试账号 | `TEST001` 学生、`VENUE001` 场地管理员、`ADMIN001` 学院管理员（密码 `Zhiyue@2026`，由 `npm run seed` 写入） |
| 场地 | 5 个，均 `available`，开放时间 08:00–20:00/21:00/22:00 |
| 预约 | 10 条（含 `confirmed`、`checked_in`、`cancelled`、`no_show` 各状态，便于演示） |
| 时段规则 | 5 条（08:00–21:00 分段，可在后台启停） |
| 人数已落库 | `reservations.people` 由创建预约接口写入；早期数据为 NULL，页面显示 `-` |
| 信用分会自动变化 | 爽约由 `noShowService` 扣 5 分（下限 0），爽约申诉通过回补 5 分（上限 100） |
| `completed` 不自动流转 | 预约结束后不会自动置为 `completed`，需定时任务或签到后置位 |
| 无软删除 | 取消是状态变更（`cancelled`），记录永久保留，便于统计与审计 |

### 增量迁移

`people` 列是后加的，**老库不要删库重建**，执行：

```bash
cd server
npm run migrate     # 幂等：已存在则跳过，不存在则 ALTER TABLE 补列
```

全新安装直接执行 `database/schema.sql`（其中已包含 `people` 列），无需迁移。

演示数据可执行 `database/seed.sql`（3 个账号、5 个场地、4 条不同状态的预约），或在 `server/` 下运行 `npm run verify:db` 在临时库中从零验证建库脚本。
