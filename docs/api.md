# 智约 · 接口文档

> 适用范围：本项目 `server/` 目录下的 Express 后端
> 版本：v1（2026-12）
> 说明：文档中的请求/响应示例均取自本机实际运行结果，字段名与类型可直接对照代码。

---

## 0. 通用约定

| 项 | 约定 |
|---|---|
| Base URL | `http://127.0.0.1:3000`（小程序端固定在 `miniprogram/utils/config.ts` 的 `API_BASE`） |
| 数据格式 | 请求体 `application/json`，响应 `application/json; charset=utf-8` |
| 统一响应结构 | `{ "code": number, "message": string, "data": any }` |
| `code` 与 HTTP 状态码 | 保持一致（201 表示创建成功，其余成功为 200） |
| 时间格式 | **请求**接受 `YYYY-MM-DD HH:mm:ss` 或 ISO `YYYY-MM-DDTHH:mm:ss`；**响应**一律为 `YYYY-MM-DD HH:mm:ss` 本地时间字符串，不含 `T`/`Z` |
| 鉴权 | 课程项目阶段未接入登录，学生固定 `userId=1`，管理员固定 `adminId=2`；管理员相关接口通过 ID 校验 `role` |
| 跨域 | 后端已启用 `cors()`，任意来源可访问（仅开发环境） |

### 错误码表

| HTTP / code | 含义 | 典型场景 |
|---|---|---|
| 200 | 请求成功 | 查询、取消、签到成功 |
| 201 | 创建成功 | 新建预约、提交申诉 |
| 400 | 参数错误 / 业务规则拒绝 | 参数缺失、时间格式错误、非 20 分钟粒度、超过 3 小时、超出开放时间、预约已开始不能取消、不在签到时间窗 |
| 403 | 无权限 | 取消他人预约、替他人签到、非管理员访问统计/审核、用户处于停权期 |
| 404 | 资源不存在 | 预约/场地/用户/申诉不存在；路由不存在时 `message` 为 `接口不存在：<METHOD> <PATH>` |
| 409 | 冲突 | 时段已被占用、间隔不足 15 分钟、重复签到、重复待审申诉、重复审核 |
| 500 | 服务器内部错误 | 数据库异常、未捕获异常（如缺少 `AI_API_KEY` 时返回 `AI服务尚未配置API密钥`） |
| 502 | 上游 AI 服务异常 | DeepSeek 超时、额度不足、返回非 JSON、返回空内容 |

### 预约状态机（`reservations.status`）

```text
confirmed ──签到成功──▶ checked_in ──(结束后)──▶ completed
    │                      ▲
    │ 用户取消              └── 不使用
    ├──────────────▶ cancelled
    │ 开始后 15 分钟未签到（定时任务）
    └──────────────▶ no_show ──(申诉通过可撤销爽约计数)
```

`pending` 与 `expired` 在 ENUM 中预留，当前业务未产生这两个状态。

---

## 1. 预约接口

### 1.1 创建预约

`POST /api/reservations`

**请求参数（JSON Body）**

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `userId` | number | 是 | 预约用户 ID |
| `venueId` | number | 是 | 场地 ID |
| `startTime` | string | 是 | 开始时间，`YYYY-MM-DD HH:mm:ss` |
| `endTime` | string | 是 | 结束时间，同上 |
| `people` | number | 否 | 使用人数，1~100 且不超过场地容量；不传按 1 处理 |

**请求示例**

```json
{
  "userId": 1,
  "venueId": 5,
  "startTime": "2026-12-12 09:00:00",
  "endTime": "2026-12-12 09:40:00",
  "people": 3
}
```

**响应示例（201，实际返回）**

```json
{
  "code": 201,
  "message": "预约创建成功",
  "data": {
    "id": 9,
    "reservationNo": "ZY1796998715790e274d9",
    "userId": 1,
    "venueId": 5,
    "startTime": "2026-12-12 09:00:00",
    "endTime": "2026-12-12 09:40:00",
    "people": 3,
    "status": "confirmed"
  }
}
```

**后端校验顺序（任一失败即返回）**

1. 参数非空 → 400 `预约参数不能为空`
2. 人数为 1~100 的整数 → 400 `预约人数必须是1至100之间的整数`
3. 时间可解析 → 400 `时间格式不正确`
4. 开始时间在未来且不超过 3 天 → 400 `只能预约当前时间之后、未来3天以内的时段`
5. 结束晚于开始 → 400 `结束时间必须晚于开始时间`
6. 时长是 20 的整数倍且 ≥20 → 400 `预约时长必须是20分钟的整数倍`
7. 时长 ≤180 → 400 `单次预约不能超过3小时`
8. 场地存在且 `status='available'` → 404 `场地不存在或暂不可预约`
9. **人数不超过场地容量** → 400 `预约人数超过场地容量（最多N人）`
10. 用户存在 → 404 `用户不存在`
11. 未处于停权期 → 403 `用户处于停权期`
12. 同一自然日且落在开放时间内 → 400 `预约时间超出场地开放时间`
13. 与已占用时段间隔 ≥15 分钟 → 409 `该时段已被预约，或与其他预约间隔不足15分钟`

**错误响应示例**

```json
{ "code": 409, "message": "该时段已被预约，或与其他预约间隔不足15分钟" }
```

```json
{ "code": 403, "message": "用户处于预约停权期" }
```

> 说明：第 8~13 步在同一个事务内完成。场地行使用 `SELECT ... FOR UPDATE` 加锁做串行化，冲突查询也使用 `FOR UPDATE` 走当前读。原因是 TiDB 默认 RR 下普通 `SELECT` 读取事务开始时的快照，等锁结束后可能看不到其他事务刚刚提交的预约；并发测试 50 路抢同一时段曾出现 10 条成功，补上冲突查询的 `FOR UPDATE` 后只有 1 条成功。

---

## 2. 查询接口

### 2.1 查询某用户的预约列表

`GET /api/reservations/user/:userId`

| 参数 | 位置 | 类型 | 必填 | 说明 |
|---|---|---|---|---|
| `userId` | path | number | 是 | 用户 ID |

**响应示例（200，实际返回，截取 1 条）**

```json
{
  "code": 200,
  "message": "预约列表获取成功",
  "data": [
    {
      "id": 9,
      "reservation_no": "ZY1796998715790e274d9",
      "user_id": 1,
      "venue_id": 5,
      "venue_name": "创新实验室",
      "venue_location": "实验楼 405 室",
      "start_time": "2026-12-12 09:00:00",
      "end_time": "2026-12-12 09:40:00",
      "people": 3,
      "created_at": "2026-12-11 22:18:35",
      "status": "cancelled"
    }
  ]
}
```

> 按 `start_time DESC` 排序。时间字段由 `DATE_FORMAT` 输出为本地时间字符串，前端可直接按字符串切分显示。

**错误**：400 `用户ID不正确`

### 2.2 查询单条预约详情

`GET /api/reservations/:id?userId=1`

| 参数 | 位置 | 类型 | 必填 | 说明 |
|---|---|---|---|---|
| `id` | path | number | 是 | 预约 ID |
| `userId` | query | number | 否 | 传入时校验归属，不匹配返回 403 |

**响应示例（200，实际返回）**

```json
{
  "code": 200,
  "message": "预约详情获取成功",
  "data": {
    "id": 9,
    "reservation_no": "ZY1796998715790e274d9",
    "user_id": 1,
    "venue_id": 5,
    "venue_name": "创新实验室",
    "venue_location": "实验楼 405 室",
    "start_time": "2026-12-12 09:00:00",
    "end_time": "2026-12-12 09:40:00",
    "people": 3,
    "created_at": "2026-12-11 22:18:35",
    "status": "cancelled",
    "cancel_reason": "用户主动取消"
  }
}
```

**错误**：400 `预约ID不正确` / 403 `无权查看其他用户的预约` / 404 `预约记录不存在`

### 2.3 查询可用场地列表

`GET /api/venues`

**响应示例（200，实际返回，截取 1 条）**

```json
{
  "code": 200,
  "message": "场地列表获取成功",
  "data": [
    {
      "id": 1,
      "name": "第一教学楼自习室",
      "location": "第一教学楼 201 室",
      "description": "安静自习空间，适合个人学习",
      "capacity": 20,
      "open_time": "08:00:00",
      "close_time": "22:00:00",
      "status": "available"
    }
  ]
}
```

> 仅返回 `status='available'` 的场地，按 `id ASC` 排序。

### 2.4 查询签到记录

`GET /api/checkins/:reservationId`

**响应示例（200，实际返回）**

```json
{
  "code": 200,
  "message": "签到记录查询成功",
  "data": [
    {
      "id": 1,
      "reservation_id": 7,
      "check_in_time": "2026-12-11 22:48:12",
      "check_in_method": "manual",
      "result": "success",
      "remark": null
    }
  ]
}
```

**错误**：400 `预约ID不正确`

### 2.5 查询某用户的申诉记录

`GET /api/appeals/user/:userId`

**响应结构示例（200）**

```json
{
  "code": 200,
  "message": "申诉记录查询成功",
  "data": [
    {
      "id": 3,
      "reservation_id": 9,
      "appeal_type": "cancel",
      "reason": "临时有事，无法到场",
      "status": "approved",
      "admin_remark": "情况属实，予以通过",
      "created_at": "2026-12-11 22:50:00",
      "reviewed_at": "2026-12-11 22:55:00"
    }
  ]
}
```

> 注意：本机库中 `appeals` 表有 2 条早期测试数据，其 `reason` 在写入时因客户端编码丢失而存成了字面 `?`，与当前代码无关（当前后端的 Node 写入中文正常）。演示前可清理：
> `DELETE FROM appeals WHERE reason LIKE '%?%';`

### 2.6 查询用户信息与信用分

`GET /api/users/:userId`

**响应示例（200，实际返回，截取 1 条记录）**

```json
{
  "code": 200,
  "message": "用户信息获取成功",
  "data": {
    "id": 1,
    "name": "测试学生",
    "studentNo": "TEST001",
    "role": "student",
    "creditScore": 100,
    "creditLevel": "信用优秀",
    "noShowCount": 0,
    "suspendedUntil": null,
    "isSuspended": false,
    "records": [
      {
        "id": 8,
        "reservationNo": "ZY179699740919920df99",
        "venueName": "图书馆讨论室 B",
        "startTime": "2026-12-12 14:00:00",
        "status": "cancelled",
        "statusText": "已取消"
      }
    ]
  }
}
```

> `creditLevel` 由后端统一换算：≥90 优秀、≥70 良好、≥50 一般、其余较差。
> `isSuspended` 由 SQL `suspended_until > NOW()` 判定，避免客户端时钟不准。
> `records` 为最近 30 天内 `no_show` 与 `cancelled` 的预约，最多 20 条。

**信用分规则（当前实现）**

| 事件 | 变化 | 实现位置 |
|---|---|---|
| 爽约（开始 15 分钟未签到） | `credit_score - 5`，下限 0 | `services/noShowService.js` |
| 爽约申诉审核通过 | `credit_score + 5`，上限 100 | `routes/appealRoutes.js` |
| 正常签到 / 取消 | 不改变信用分 | — |

> 该档位是课程项目的简化约定，若评审要求不同的扣分标准，只需改这两条 SQL 的常量。

**错误**：400 `用户ID不正确` / 404 `用户不存在`

---

## 3. 签到接口

### 3.1 学生签到

`POST /api/checkins/:reservationId`

| 字段 | 位置 | 类型 | 必填 | 说明 |
|---|---|---|---|---|
| `reservationId` | path | number | 是 | 预约 ID |
| `userId` | body | number | 是 | 操作者 ID，必须与预约归属一致 |
| `method` | body | string | 否 | `manual`（默认）/ `qr_code` |

**请求示例**

```json
{ "userId": 1, "method": "manual" }
```

**响应示例（200）**

```json
{
  "code": 200,
  "message": "签到成功",
  "data": {
    "reservationId": 9,
    "userId": 1,
    "checkInTime": "2026-12-11 22:48:12",
    "status": "checked_in"
  }
}
```

**校验顺序**

1. ID 合法 → 400 `预约ID或用户ID不正确`
2. `method` 合法 → 400 `签到方式不正确`
3. 预约存在 → 404 `预约记录不存在`
4. 归属一致 → 403 `无权为其他用户的预约签到`
5. **未签到过** → 409 `该预约已经签到`
6. 状态为 `confirmed` → 400 `当前预约状态不允许签到`
7. 当前时间 ∈ `[开始-15min, 结束]` → 400 `当前不在允许签到的时间范围内`

> 第 5 步必须在第 6 步之前：签到成功后状态变为 `checked_in`，若先判状态，重复签到只会得到 400，409 分支成为死代码。
> 签到成功后同时写入 `check_ins` 并在同一事务内把预约状态置为 `checked_in`。

---

## 4. 取消接口

`DELETE /api/reservations/:id?userId=1`

| 参数 | 位置 | 类型 | 必填 | 说明 |
|---|---|---|---|---|
| `id` | path | number | 是 | 预约 ID |
| `userId` | query **或** body | number | 是 | 必须与预约归属一致 |
| `reason` | query **或** body | string | 否 | 取消原因，默认 `用户主动取消` |

**响应示例（200，实际返回）**

```json
{
  "code": 200,
  "message": "预约取消成功",
  "data": { "reservationId": 9, "status": "cancelled" }
}
```

**校验顺序**

1. ID 合法 → 400 `预约ID不正确`
2. 用户 ID 非空 → 400 `用户ID不能为空`
3. 预约存在（`FOR UPDATE`）→ 404 `预约记录不存在`
4. 归属一致 → 403 `无权取消其他用户的预约`
5. 状态为 `confirmed`/`pending` → 400 `当前预约状态不允许取消`
6. 尚未开始 → 400 `预约已经开始，不能取消`

> 兼容两种传参：`?userId=1` 或 JSON body `{"userId":1,"reason":"..."}`。
> **不要直接解构 `req.body`**：DELETE 常无请求体，Express 5 下 `req.body` 可能为 `undefined`，解构会抛 `TypeError` 变成 500。

**状态码示例**

| 场景 | 响应 |
|---|---|
| 缺少 userId | 400 `用户ID不能为空` |
| 越权 | 403 `无权取消其他用户的预约` |
| 重复取消 | 400 `当前预约状态不允许取消` |
| 预约不存在 | 404 `预约记录不存在` |

---

## 5. 统计接口（管理员）

三个接口均要求 `adminId` 对应用户的 `role='college_admin'`，否则 403 `无权查看统计数据`。

### 5.1 预约总体统计

`GET /api/statistics/overview?adminId=2`

**响应示例（200，实际返回）**

```json
{
  "code": 200,
  "message": "预约总体统计成功",
  "data": {
    "totalReservations": 8,
    "confirmedCount": 0,
    "checkedInCount": 1,
    "completedCount": 0,
    "cancelledCount": 4,
    "noShowCount": 3,
    "expiredCount": 0,
    "totalUsers": 2,
    "totalVenues": 5
  }
}
```

> 计数字段全部为数字类型（SQL 中用 `CAST(... AS UNSIGNED)`），避免 `SUM()` 返回 DECIMAL 时被序列化成字符串。
> `totalUsers` 只统计 `role='student'`。

### 5.2 各场地预约统计

`GET /api/statistics/venues?adminId=2`

**响应示例（200，实际返回，截取 1 条）**

```json
{
  "code": 200,
  "message": "场地统计成功",
  "data": [
    {
      "venueId": 1,
      "venueName": "第一教学楼自习室",
      "venueStatus": "available",
      "totalReservations": 5,
      "completedCount": 0,
      "cancelledCount": 1,
      "noShowCount": 3
    }
  ]
}
```

> 使用 `LEFT JOIN`，无预约的场地也会返回（计数为 0）；按预约总数降序。

### 5.3 近 7 天每日趋势

`GET /api/statistics/daily?adminId=2`

**响应示例（200，实际返回）**

```json
{
  "code": 200,
  "message": "每日预约趋势统计成功",
  "data": [
    { "date": "2026-12-07", "totalReservations": 1, "completedCount": 0, "cancelledCount": 0, "noShowCount": 1 },
    { "date": "2026-12-09", "totalReservations": 3, "completedCount": 0, "cancelledCount": 1, "noShowCount": 1 }
  ]
}
```

> 按 `创建时间` 统计最近 7 个自然日；`date` 为 `YYYY-MM-DD` 字符串。
> 注意：`SELECT` 与 `GROUP BY` 必须使用同一表达式 `DATE_FORMAT(created_at,'%Y-%m-%d')`，否则 MySQL `only_full_group_by` 会报 1055。

---

## 6. 申诉接口

### 6.1 提交申诉

`POST /api/appeals`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `reservationId` | number | 是 | 关联预约 ID |
| `userId` | number | 是 | 申诉人 ID |
| `appealType` | string | 是 | `cancel`（取消申诉）/ `no_show_appeal`（爽约申诉） |
| `reason` | string | 是 | 1~1000 字 |

**响应示例（201）**

```json
{
  "code": 201,
  "message": "申诉提交成功",
  "data": { "appealId": 4, "reservationId": 9, "status": "pending" }
}
```

**校验**：参数 → `appealType` 合法 → `reason` 非空且 ≤1000 → 预约存在 → 归属一致（403）→ 类型与状态匹配（`no_show_appeal` 需爽约、`cancel` 需已取消，否则 400）→ 无同类型待审申诉（409）→ 写入。

### 6.2 管理员查询待审核申诉

`GET /api/appeals/pending?adminId=2`

**响应示例（200）**

```json
{
  "code": 200,
  "message": "待审核申诉查询成功",
  "data": [
    {
      "id": 4,
      "reservation_id": 9,
      "user_id": 1,
      "user_name": "测试学生",
      "appeal_type": "cancel",
      "reason": "临时有事",
      "status": "pending",
      "created_at": "2026-12-11 22:50:00"
    }
  ]
}
```

**错误**：400 `请提供管理员ID` / 403 `只有学院管理员可以查看待审核申诉`

### 6.3 管理员审核申诉

`PUT /api/appeals/:id/review`

| 字段 | 位置 | 类型 | 必填 | 说明 |
|---|---|---|---|---|
| `id` | path | number | 是 | 申诉 ID |
| `adminId` | body | number | 是 | 管理员 ID |
| `decision` | body | string | 是 | `approved` / `rejected` |
| `adminRemark` | body | string | 否 | 审核意见，≤1000 字 |

**响应示例（200）**

```json
{ "code": 200, "message": "申诉已批准", "data": { "appealId": 4, "status": "approved" } }
```

**批准爽约申诉的连带处理（同一事务内）**

1. 校验对应预约状态仍为 `no_show`（否则 409 `对应爽约记录状态异常，无法批准申诉`）
2. `no_show_count = GREATEST(no_show_count - 1, 0)`
3. 重新统计近 7 天有效爽约次数（排除已批准的申诉）
4. 若有效次数 < 2，则 `suspended_until = NULL`（仅在仍处于停权期时解除）

**错误**：400 参数错误 / 403 `只有学院管理员可以审核申诉` / 404 / 409 `该申诉已经审核，不能重复处理`

---

## 7. AI 接口（DeepSeek）

统一使用 `model: deepseek-flash`，`temperature` 分别为 0.3 / 0.1 / 0.3。

### 7.1 规则问答

`POST /api/ai/chat`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `message` | string | 是 | 1~1000 字 |

**响应示例（200，实际返回）**

```json
{
  "code": 200,
  "message": "AI回答成功",
  "data": { "answer": "单次预约最长可预约 **3小时**。" }
}
```

**错误**：400 `请输入问题内容` / 400 `问题长度不能超过1000字` / 500 `AI服务尚未配置API密钥` / 502 `AI服务调用失败，请检查API配置或稍后重试`

### 7.2 自然语言解析预约需求

`POST /api/ai/parse-reservation`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `message` | string | 是 | 1~500 字自然语言描述 |

**响应示例（200，实际返回）**

```json
{
  "code": 200,
  "message": "预约需求解析成功",
  "data": {
    "date": "2026-12-12",
    "startTime": "2026-12-12 14:00:00",
    "endTime": "2026-12-12 15:00:00",
    "people": 2,
    "preference": "安静的讨论室"
  }
}
```

> `startTime`/`endTime` **已包含日期**，小程序端不要再用 `date` 二次拼接，否则会得到 `2026-12-12T2026-12-12 14:00:00:00`。
> 解析结果只做推荐，**不代表预约成功**，最终必须调用 `POST /api/reservations` 由后端校验。

**错误**：400 参数错误 / 502 `AI解析结果格式异常，请重新描述预约需求`（模型返回非 JSON）/ 502 `AI解析的人数不正确，请重新输入`（人数非 1~100 整数）

### 7.3 智能场地推荐

`POST /api/ai/recommend`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `people` | number | 是 | 1~100 |
| `preference` | string | 否 | 偏好描述 |
| `startTime` | string | 否 | 与 `endTime` 必须同时提供 |
| `endTime` | string | 否 | 同上 |

**响应示例（200，实际返回，截断）**

```json
{
  "code": 200,
  "message": "场地推荐成功",
  "data": {
    "answer": "## 推荐场地\n\n### 首选：图书馆讨论室 B\n- **推荐理由**：容量 6 人，与 4 人规模最匹配……\n\n⚠️ 以上仅为场地推荐，不代表预约成功；最终结果以系统预约接口校验为准。",
    "candidates": [
      {
        "id": 3,
        "name": "图书馆讨论室 B",
        "location": "图书馆三楼 B 区",
        "description": "适合多人协作学习",
        "capacity": 6,
        "open_time": "08:00:00",
        "close_time": "21:00:00",
        "status": "available"
      }
    ]
  }
}
```

> 先由 SQL 过滤（容量、开放时间、冲突），再把真实候选交给模型组织语言，**模型不得编造场地**。
> 无候选时仍返回 200，`answer` 为提示语、`candidates` 为空数组。

**错误**：400 `请输入1至100之间的有效人数` / 400 `请同时提供预约开始时间和结束时间` / 400 `预约时间格式不正确或结束时间早于开始时间` / 502

---

## 8. 鉴权接口

管理后台使用账号密码登录，拿到令牌后放在 `Authorization: Bearer <token>` 里。

### 8.1 登录

`POST /api/auth/login`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `account` | string | 是 | 学号/工号（`student_no`），也支持手机号 |
| `password` | string | 是 | 密码 |

**请求示例**

```json
{ "account": "ADMIN001", "password": "Zhiyue@2026" }
```

**响应示例（200）**

```json
{
  "code": 200,
  "message": "登录成功",
  "data": {
    "token": "eyJ1aWQiOjIsInJvbGUiOiJjb2xsZWdlX2FkbWluIiwiZXhwIjoxNzY1NTAwMDAwMDAwfQ.7mY...",
    "user": {
      "id": 2,
      "name": "王院务",
      "studentNo": "ADMIN001",
      "role": "college_admin",
      "creditScore": 100,
      "noShowCount": 0
    }
  }
}
```

**错误**：400 `请输入账号和密码` / 401 `账号或密码不正确` / 401 `该账号尚未设置密码，请先执行 npm run seed:accounts`

> 令牌为 HMAC-SHA256 签名的自包含字符串，有效期 12 小时；服务端不存会话，改 `AUTH_SECRET` 会让全部令牌失效。

### 8.2 当前用户

`GET /api/auth/me`（需令牌）

**响应示例（200）**

```json
{
  "code": 200,
  "message": "获取当前用户成功",
  "data": {
    "id": 2, "name": "王院务", "studentNo": "ADMIN001",
    "role": "college_admin", "creditScore": 100, "noShowCount": 0,
    "suspendedUntil": null
  }
}
```

**错误**：401 `未登录或登录已过期，请重新登录`

---

## 9. 管理后台接口

前缀 `/api/admin`，**全部需要令牌**，且角色为 `college_admin` 或 `venue_admin`；
标注「仅学院管理员」的写操作对 `venue_admin` 返回 403。

| 方法 | 路径 | 说明 | 角色 |
|---|---|---|---|
| GET | `/api/admin/overview` | 概览：预约/用户/场地统计 + 今日预约 | 两者 |
| GET | `/api/admin/reservations` | 预约列表，支持 `status`、`venueId`、`keyword`、`page`、`pageSize` | 两者 |
| POST | `/api/admin/reservations/:id/cancel` | 管理员取消预约（body: `reason`） | 两者 |
| GET | `/api/admin/users` | 用户列表（含信用分、停权状态） | 两者 |
| POST | `/api/admin/users/:id/unsuspend` | 解除停权 | 仅学院管理员 |
| GET | `/api/admin/venues` | 场地列表（含 `image_url`） | 两者 |
| POST | `/api/admin/venues` | 新增场地 | 仅学院管理员 |
| PATCH | `/api/admin/venues/:id` | 改场地（`name`/`location`/`capacity`/`openTime`/`closeTime`/`status`/`imageUrl`） | 仅学院管理员 |
| GET | `/api/admin/slots` | 时段规则列表 | 两者 |
| POST | `/api/admin/slots` | 新增时段规则 | 仅学院管理员 |
| PATCH | `/api/admin/slots/:id` | 启停时段规则（body: `enabled`） | 仅学院管理员 |

**预约列表响应示例（200）**

```json
{
  "code": 200,
  "message": "预约列表获取成功",
  "data": {
    "total": 10,
    "page": 1,
    "pageSize": 10,
    "list": [
      {
        "id": 4,
        "reservation_no": "ZYSEED0004",
        "user_id": 1,
        "user_name": "张小明",
        "venue_id": 4,
        "venue_name": "大学生活动中心会议室",
        "start_time": "2026-12-08 11:00:00",
        "end_time": "2026-12-08 12:00:00",
        "people": 4,
        "status": "cancelled",
        "statusText": "已取消",
        "cancel_reason": "临时有事",
        "created_at": "2026-12-12 13:52:10"
      }
    ]
  }
}
```

**错误**：401 未登录 / 403 `当前角色无权访问该功能` / 400 参数错误 / 404 资源不存在 / 409

---

## 10. 上传接口

### 10.1 上传配置

`GET /api/uploads/config`

```json
{
  "code": 200,
  "message": "上传配置获取成功",
  "data": {
    "driver": "local",
    "maxBytes": 5242880,
    "allowedTypes": ["image/png", "image/jpeg", "image/webp"],
    "scenes": ["venue_image", "checkin_photo", "other"]
  }
}
```

### 10.2 上传图片

`POST /api/uploads`（base64 提交，无需登录）

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `filename` | string | 否 | 原始文件名，仅用于推断扩展名 |
| `contentType` | string | 是 | `image/png` / `image/jpeg` / `image/webp` |
| `dataBase64` | string | 是 | 图片 base64（不含 `data:` 前缀），≤5MB |
| `scene` | string | 否 | `venue_image` / `checkin_photo` / `other` |

**响应示例（201，local 驱动）**

```json
{
  "code": 201,
  "message": "上传成功",
  "data": {
    "mode": "stored",
    "key": "202612/1765xxxx-ab12cd.png",
    "url": "/uploads/202612/1765xxxx-ab12cd.png",
    "size": 95,
    "scene": "venue_image"
  }
}
```

**响应示例（201，s3 驱动）** —— 客户端需再 `PUT` 一次到 `uploadUrl`：

```json
{
  "code": 201,
  "message": "上传成功",
  "data": {
    "mode": "presigned",
    "key": "202612/1765xxxx-ab12cd.png",
    "url": "https://<桶域名>/202612/1765xxxx-ab12cd.png",
    "uploadUrl": "https://<endpoint>/<bucket>/202612/...?X-Amz-Algorithm=...&X-Amz-Signature=...",
    "contentType": "image/png",
    "size": 95,
    "scene": "venue_image"
  }
}
```

**错误**：400 `缺少图片数据（dataBase64 必填）` / 400 `不支持的图片类型：...` / 400 `图片超过大小限制（5MB）` / 500 `对象存储未配置：...`

> 数据库里**只保存 URL**（`venues.image_url`），不存二进制。

---

## 11. 健康检查

| 接口 | 说明 |
|---|---|
| `GET /` | **管理后台单页入口**（返回 `admin/index.html`，SPA 兜底） |
| `GET /api/info` | 返回 `{"code":200,"message":"智约校园共享空间预约平台后端运行成功"}` |
| `GET /api/health` | 返回 `{"code":200,"message":"后端和数据库连接正常","database":1,"storageDriver":"local","nodeEnv":"production"}`；数据库不通时 500 |
| `GET /api/unknown` | 404 `{"code":404,"message":"接口不存在：GET /api/unknown"}` |

---

## 12. 接口总览

| # | 方法 | 路径 | 分组 | 权限 |
|---|---|---|---|---|
| 1 | POST | `/api/reservations` | 预约 | 登录学生（当前固定 userId=1） |
| 2 | GET | `/api/reservations/user/:userId` | 查询 | 本人 |
| 3 | GET | `/api/reservations/:id` | 查询 | 本人（传 userId 时校验） |
| 4 | GET | `/api/venues` | 查询 | 公开 |
| 5 | GET | `/api/checkins/:reservationId` | 签到/查询 | 公开 |
| 6 | GET | `/api/appeals/user/:userId` | 查询 | 本人 |
| 7 | GET | `/api/users/:userId` | 查询 | 公开（课程阶段） |
| 8 | POST | `/api/checkins/:reservationId` | 签到 | 预约本人 |
| 9 | DELETE | `/api/reservations/:id` | 取消 | 预约本人 |
| 10 | GET | `/api/statistics/overview` | 统计 | 学院管理员 |
| 11 | GET | `/api/statistics/venues` | 统计 | 学院管理员 |
| 12 | GET | `/api/statistics/daily` | 统计 | 学院管理员 |
| 13 | POST | `/api/appeals` | 申诉 | 预约本人 |
| 14 | GET | `/api/appeals/pending` | 申诉 | 学院管理员 |
| 15 | PUT | `/api/appeals/:id/review` | 申诉 | 学院管理员 |
| 16 | POST | `/api/ai/chat` | AI | 公开 |
| 17 | POST | `/api/ai/parse-reservation` | AI | 公开 |
| 18 | POST | `/api/ai/recommend` | AI | 公开 |
| 19 | GET | `/api/health` | 运维 | 公开 |
| 20 | POST | `/api/auth/login` | 鉴权 | 公开 |
| 21 | GET | `/api/auth/me` | 鉴权 | 登录用户 |
| 22 | GET | `/api/admin/overview` | 管理 | college_admin / venue_admin |
| 23 | GET | `/api/admin/reservations` | 管理 | college_admin / venue_admin |
| 24 | POST | `/api/admin/reservations/:id/cancel` | 管理 | college_admin / venue_admin |
| 25 | GET | `/api/admin/users` | 管理 | college_admin / venue_admin |
| 26 | POST | `/api/admin/users/:id/unsuspend` | 管理 | college_admin |
| 27 | GET | `/api/admin/venues` | 管理 | college_admin / venue_admin |
| 28 | POST | `/api/admin/venues` | 管理 | college_admin |
| 29 | PATCH | `/api/admin/venues/:id` | 管理 | college_admin |
| 30 | GET | `/api/admin/slots` | 管理 | college_admin / venue_admin |
| 31 | POST | `/api/admin/slots` | 管理 | college_admin |
| 32 | PATCH | `/api/admin/slots/:id` | 管理 | college_admin |
| 33 | GET | `/api/uploads/config` | 上传 | 公开 |
| 34 | POST | `/api/uploads` | 上传 | 公开 |
| 35 | GET | `/api/info` | 运维 | 公开 |
