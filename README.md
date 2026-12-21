# 智约——校园共享空间预约平台

面向校园师生的共享空间（自习室、讨论室、会议室）预约系统：**微信小程序（TypeScript）+ Node.js/Express 后端 + MySQL 8.4 + DeepSeek AI**。

学生端可以查场地、AI 自然语言下单、提交预约、查看/取消预约、扫码签到、提交申诉、查看信用分；管理员端提供预约统计、场地统计、待审申诉审核接口。**所有业务规则（时间粒度、时长、间隔、开放时间、停权、冲突）都由后端执行**，AI 只负责理解需求与推荐，不替代后端校验。

## 线上环境

- 管理后台：<https://zhiyue-tazg.onrender.com/>
- 健康检查：<https://zhiyue-tazg.onrender.com/api/health>
- 部署方式：GitHub → Render（Node Web Service）→ TiDB Cloud（MySQL 兼容）
- 演示账号：`ADMIN001` / `Zhiyue@2026`（学院管理员），详见 `docs/go-live-checklist.md`
- 小程序体验版：版本 `1.0.0`，二维码有效期至 2026-12-27（`docs/screenshots/trial-version-qr.png`）
- 部署过程与验证记录：`docs/deploy.md` 附录 B、`docs/go-live-checklist.md`

> Render 免费实例闲置后会休眠，首次访问需等待约 50 秒冷启动。

---

## 一、功能模块

| 模块 | 页面/接口 | 说明 |
|---|---|---|
| 首页 | `pages/index` | 场地列表、类型筛选、自然语言 AI 下单入口 |
| 预约下单 | `pages/booking` | 选日期/时间/人数，前端预校验后提交 `POST /api/reservations` |
| 我的预约 | `pages/mybooking` | `GET /api/reservations/user/:id` 拉真实数据，支持筛选与取消 |
| 扫码签到 | `pages/checkin` | `GET /api/reservations/:id` + `POST /api/checkins/:id` 真实落库 |
| 取消与申诉 | `pages/appeal` | 取消预约、提交申诉、查看申诉记录与审核意见 |
| 信用分 | `pages/credit` | `GET /api/users/:id` 读取信用分、爽约次数、停权状态与扣分记录 |
| AI 能力 | `/api/ai/*` | 规则问答、自然语言解析、场地推荐 |
| 统计（管理员） | `/api/statistics/*` | 总体统计、场地统计、近 7 天趋势 |
| 爽约处理 | `services/noShowService` | 启动时 + 每分钟扫描，超 15 分钟未签到自动转 `no_show`，2 次停权 7 天 |
| **管理后台** | `admin/` | 零构建单页：概览、预约管理、场地管理（含图片上传）、申诉审核、用户与信用、时段规则 |
| **登录鉴权** | `/api/auth/*` | 账号密码登录，三角色（学生 / 场地管理员 / 学院管理员），HMAC 令牌 + scrypt 密码哈希 |
| **对象存储** | `/api/uploads` | local 落盘或 S3 兼容预签名直传，数据库只存 URL |

---

## 二、技术栈

| 层 | 选型 | 版本 |
|---|---|---|
| 前端 | 微信小程序 + TypeScript | TS 编译插件 `typescript` |
| 后端 | Node.js + Express | Node 24 / Express 5 |
| 数据库 | MySQL（InnoDB，utf8mb4） | 8.4.13 |
| 数据库驱动 | mysql2/promise（连接池） | ^3.26 |
| AI | DeepSeek（OpenAI 兼容 SDK） | model `deepseek-flash` |
| 管理后台 | 零构建单页（原生 JS + history 路由） | 无构建链，Nginx 直接托管 |
| 部署 | Nginx + systemd（PM2 备选） | HTTP，同域反代 |
| 版本管理 | Git / GitHub | 仓库含 `.git` |

---

## 三、系统架构

```text
┌──────────────────────────────┐
│ 微信开发者工具模拟器 / 真机    │
│ 小程序（WXML + WXSS + TS）    │
└──────────────┬───────────────┘
               │ HTTP + JSON（wx.request）
               ▼
┌──────────────────────────────┐          ┌────────────────────────┐
│ Node.js + Express  :3000      │  mysql2  │ MySQL 8.4  zhiyue       │
│  ├ routes/   7 个路由模块      │◀────────▶│ users / venues         │
│  ├ services/ 爽约扫描任务      │  连接池   │ reservations / check_ins│
│  └ utils/    时间格式化        │          │ appeals                │
└──────────────┬───────────────┘          └────────────────────────┘
               │ HTTPS（OpenAI SDK）
               ▼
┌──────────────────────────────┐
│ DeepSeek API                  │
│ deepseek-flash                │
└──────────────────────────────┘
```

**预约主链路（写操作全在事务里）：**

```text
小程序 booking.ts
  → 前端预校验（人数/粒度/时长/3天）
  → POST /api/reservations
       后端：参数与格式校验 → 场地可用性 → 用户停权 → 开放时间 → 冲突(15分钟间隔)
             → 生成预约号 → INSERT（事务 + FOR UPDATE）
  → 返回 201 → 跳转「我的预约」
```

---

## 四、目录结构

```text
低保真原型/
├── miniprogram/                  # 小程序源码
│   ├── pages/
│   │   ├── index/                # 首页 + AI 下单入口
│   │   ├── booking/              # 预约下单
│   │   ├── mybooking/            # 我的预约
│   │   ├── checkin/              # 扫码签到（模拟扫码，真实落库）
│   │   ├── appeal/               # 取消与申诉
│   │   ├── credit/               # 信用分
│   │   └── logs/                 # 示例组件页
│   ├── utils/
│   │   ├── config.ts             # 后端地址、测试用户ID（共享模块）
│   │   └── util.ts               # 时间格式化
│   ├── app.ts / app.json / app.wxss
├── typings/                      # 小程序 TypeScript 类型定义
├── server/                       # 后端
│   ├── src/
│   │   ├── app.js                # 入口：中间件、路由挂载、静态托管、爽约定时任务
│   │   ├── config/db.js          # mysql2 连接池
│   │   ├── middleware/auth.js    # Bearer 令牌解析、角色守卫
│   │   ├── storage/index.js      # 对象存储适配（local / s3 预签名）
│   │   ├── routes/
│   │   │   ├── authRoutes.js     # 登录、当前用户
│   │   │   ├── adminRoutes.js    # 管理端：概览/预约/用户/场地/时段规则
│   │   │   ├── uploadRoutes.js   # 图片上传
│   │   │   ├── venueRoutes.js    # 场地
│   │   │   ├── userRoutes.js     # 用户/信用分
│   │   │   ├── reservationRoutes.js  # 预约：列表/详情/创建/取消
│   │   │   ├── checkinRoutes.js  # 签到：签到/查询
│   │   │   ├── appealRoutes.js   # 申诉：提交/查询/待审/审核
│   │   │   ├── statisticsRoutes.js   # 统计
│   │   │   └── aiRoutes.js       # AI 问答/解析/推荐
│   │   ├── services/noShowService.js # 爽约自动处理
│   │   └── utils/
│   │       ├── datetime.js       # Date → "YYYY-MM-DD HH:mm:ss"
│   │       └── auth.js           # scrypt 密码哈希、HMAC 令牌
│   ├── scripts/                  # migrate / seed / verify-db / storage-check
│   ├── test/                     # api-smoke（60 条）、admin-smoke（47 条）
│   ├── uploads/                  # local 驱动的上传目录（仅本地/演示）
│   ├── .env.example              # 环境变量样例（真实 .env 不入库）
│   └── package.json
├── admin/                        # 管理后台（零构建单页，发布产物）
│   ├── index.html
│   ├── app.js                    # 6 个页面 + history 路由
│   └── style.css
├── deploy/                       # 部署工程
│   ├── nginx.conf                # SPA 兜底 + /api 反代 + /uploads
│   ├── zhiyue-api.service        # systemd 单元
│   ├── ecosystem.config.js       # PM2 备选
│   └── deploy.sh                 # 一键部署脚本
├── database/
│   ├── schema.sql                # 建表脚本（6 张表）
│   └── seed.sql                  # 静态演示数据
├── docs/
│   ├── api.md                    # 接口文档
│   ├── database.md               # 数据库设计说明
│   ├── ai-log.md                 # AI 使用日志
│   ├── deploy.md                 # 部署文档（从空服务器到可访问）
│   └── go-live-checklist.md      # 上线记录单（六段勾选 + 截图位）
├── project.config.json           # 微信开发者工具配置（含 TS 编译插件）
├── tsconfig.json                 # 严格模式：strict + noUnusedLocals
└── README.md
```

---

## 五、启动步骤

### 1. 准备数据库

```bash
# 1) 建库建表
mysql -u root -p < database/schema.sql
# 2) 导入演示数据（可选，但强烈建议：账号/场地/预约记录一次就位）
mysql -u root -p zhiyue < database/seed.sql
```

`seed.sql` 提供 3 个账号（学生 `id=1`、学院管理员 `id=2`、申诉测试学生 `id=3`）、5 个场地，以及覆盖 `checked_in` / `no_show` / `cancelled` / `confirmed` 四种状态的预约记录，时间用 `NOW()` 相对计算，任何时间导入都是"近几天"的数据。

也可以手工插入最小数据：

```sql
USE zhiyue;
INSERT INTO users (student_no, name, role) VALUES ('TEST001', '测试学生', 'student');
INSERT INTO users (student_no, name, role) VALUES ('ADMIN001', '测试学院管理员', 'college_admin');
INSERT INTO venues (name, location, description, capacity, open_time, close_time)
VALUES ('第一教学楼自习室', '第一教学楼 201 室', '安静自习空间', 20, '08:00:00', '22:00:00');
```

### 2. 启动后端

```bash
cd server
cp .env.example .env      # Windows: copy .env.example .env
# 编辑 .env，填写 DB_PASSWORD、AUTH_SECRET、DEEPSEEK_API_KEY

npm install
npm run migrate           # 补齐 people / password_hash / image_url 列与 time_slot_rules 表（幂等）
npm run seed              # 三个演示账号 + 5 场地 + 5 时段规则 + 补足 10 条历史预约（幂等）
npm start                 # 或 npx nodemon src/app.js
```

启动成功会看到：

```text
智约后端服务已启动：http://localhost:3000
存储驱动：local，管理后台：E:\weixinkaifa\低保真原型\admin
[爽约处理] 本次处理 0 条预约
```

自检：浏览器打开 `http://127.0.0.1:3000/api/health`，应返回 `{"code":200,"message":"后端和数据库连接正常"}`。

### 3. 打开管理后台

后端启动后它就在**同域**直接托管管理后台，不需要另起前端服务：

```text
http://127.0.0.1:3000/            → 管理后台登录页
http://127.0.0.1:3000/reservations → 子路由直接访问/刷新都不会 404（SPA 兜底）
```

### 演示账号（密码统一 `Zhiyue@2026`）

| 角色 | 账号 | 权限 |
|---|---|---|
| 学生 | `TEST001` | 小程序端：预约、签到、取消、申诉、看信用分 |
| 场地管理员 | `VENUE001` | 后台：查看预约与场地（只读） |
| 学院管理员 | `ADMIN001` | 后台：全部功能（统计、取消预约、场地增改、申诉审核、解除停权、时段规则） |

> 密码由 `npm run seed` 写入（`DEMO_PASSWORD` 可覆盖）。**正式环境请务必修改**，并换掉 `.env` 里的 `AUTH_SECRET`。

### 4. 启动小程序

1. 微信开发者工具 → 导入项目 → 选择 `低保真原型/` 目录（`miniprogramRoot` 已指向 `miniprogram/`）。
2. AppID 使用测试号或个人 AppID 即可。
3. 项目已开启 TypeScript 编译插件（`project.config.json` 的 `useCompilerPlugins: ["typescript"]`），保存 `.ts` 会自动编译。
4. 详情 → 本地设置 → 勾选 **「不校验合法域名、web-view（业务域名）、TLS 版本以及 HTTPS 证书」**（否则 `http://127.0.0.1:3000` 会被拦截）。
5. 编译运行。

> 线上环境直接使用 `https://zhiyue-tazg.onrender.com`（已配置），本地开发再改回 `http://127.0.0.1:3000`。模拟器用本地地址或线上地址均可；**真机调试**需填电脑的局域网 IP（如 `http://192.168.1.10:3000`）或线上 HTTPS 地址。

---

## 六、环境变量清单（`server/.env`）

| 变量 | 必填 | 示例 | 说明 |
|---|---|---|---|
| `NODE_ENV` | 否 | `production` | 运行环境标记 |
| `PORT` | 否 | `3000` | 后端端口，生产只绑本机由 Nginx 反代 |
| `AUTH_SECRET` | **是** | `<openssl rand -hex 32>` | 登录令牌签名密钥，换掉后所有会话失效 |
| `DB_HOST` | 是 | `127.0.0.1` | MySQL 地址（用 `127.0.0.1` 可避免部分环境解析到 IPv6） |
| `DB_PORT` | 是 | `3306` | MySQL 端口 |
| `DB_USER` | 是 | `root` | 数据库账号（生产建议专用账号） |
| `DB_PASSWORD` | 是 | `******` | 数据库密码，**不要提交到仓库** |
| `DB_NAME` | 是 | `zhiyue` | 库名，需与 `schema.sql` 一致 |
| `DB_SSL` | 否 | `true` | 云数据库（如 TiDB Cloud）需开启 TLS；本地 MySQL 可保持 `false` |
| `DB_SSL_CA` | 否 | `certs/isrgrootx1.pem` | CA 证书路径，相对于 `server/`；启用 TLS 时必填 |
| `DEEPSEEK_API_KEY` | AI 功能必填 | `sk-...` | 缺失时 AI 接口返回 500「AI服务尚未配置API密钥」 |
| `DEEPSEEK_BASE_URL` | 否 | `https://api.deepseek.com` | 不填时代码内默认同值 |
| `STORAGE_DRIVER` | 否 | `local` / `s3` | 本地磁盘或对象存储，默认 `local` |
| `STORAGE_LOCAL_DIR` | 否 | `server/uploads` | local 驱动落盘目录 |
| `STORAGE_PUBLIC_BASE` | 否 | `http://1.2.3.4` | 生成图片绝对地址的前缀，留空用相对路径 |
| `STORAGE_S3_*` | s3 时必填 | 见 `.env.example` | 端点/桶/区域/AK/SK/公网前缀 |
| `DEMO_PASSWORD` | 否 | `Zhiyue@2026` | `npm run seed` 使用的演示密码 |

`.gitignore` 已忽略 `.env`、`node_modules/`、`uploads/` 下的上传文件，仓库内只保留 `.env.example`。

---

## 七、关键设计说明

1. **业务规则由后端执行**：前端校验只为体验，`POST /api/reservations` 会独立重算人数容量、粒度、时长、开放时间、冲突与停权，绕过前端也拦得住。
2. **时间统一用本地时间字符串**：MySQL `DATETIME` 由 `DATE_FORMAT` 直接输出 `YYYY-MM-DD HH:mm:ss`，避免 mysql2 把 Date 序列化成 UTC 的 `...Z`（否则小程序显示会差 8 小时，详见 `docs/ai-log.md` 第 1、5 条）。
3. **写操作使用事务 + `FOR UPDATE`**：创建、取消、签到、申诉审核都在事务内加行锁，避免并发下的状态错乱。预约冲突查询同样使用 `FOR UPDATE`（TiDB 下普通 `SELECT` 是快照读，判重必须走当前读）。
4. **冲突检测用区间重叠 + 缓冲**：`start_time < 新结束+15min AND end_time > 新开始-15min`，而不是对 `(venue_id, start_time)` 建唯一索引——后者挡不住跨时段的区间重叠。
5. **状态机单一来源**：`reservations.status` 的合法取值由 `ENUM` 约束，页面只做文案映射。
6. **鉴权不引第三方库**：密码用 Node 内置 `crypto.scrypt` 加盐慢哈希，令牌用 HMAC-SHA256 自包含签名（`utils/auth.js`），部署时无需额外系统依赖。
7. **管理后台零构建**：`admin/` 直接是发布产物，Nginx 静态托管 + `try_files` 兜底；接口同域 `/api`，不产生跨域。
8. **二进制不进库**：上传走 `storage/` 适配层，`local` 落盘或 `s3` 预签名直传，数据库只保存 URL 字符串。

---

## 八、常见错误排查

| 现象 | 原因 | 处理 |
|---|---|---|
| `无法连接服务器` / 全部接口失败 | 后端没启动，或端口被占 | `netstat -ano \| findstr :3000` 查占用；换 `PORT` 或结束旧进程 |
| `/api/health` 返回 500「数据库连接失败」 | MySQL 未启动 / `.env` 密码错 / 库不存在 | 先 `mysql -u root -p` 手动连一次，确认 `zhiyue` 存在 |
| 小程序报 `request:fail url not in domain list` | 开发者工具未关域名校验；或真机体验版未打开调试 / request 合法域名未生效 | 开发者工具勾选「不校验合法域名」；手机体验版在右上角【…】→【打开调试】，临时跳过域名校验；正式发布仍需配置已备案的 HTTPS 合法域名 |
| AI 接口 502 | 密钥无效、额度不足或网络不通 | 看后端控制台 `AI接口调用失败：` 后面打印的真实错误 |
| AI 接口 500「AI服务尚未配置API密钥」 | `.env` 缺 `DEEPSEEK_API_KEY` | 补上并重启后端 |
| 页面时间比实际少 8 小时 / 带 `T`、`Z` | 接口返回了 Date 序列化的 UTC 字符串 | 确认后端查询用了 `DATE_FORMAT(...)`，且返回 `"YYYY-MM-DD HH:mm:ss"` |
| 开发者工具「问题」面板 `TS2451 Cannot redeclare block-scoped variable` | 多个 `.ts` 顶层声明了同名 `const`，且文件没有 import/export 被当作全局脚本 | 共享配置放 `utils/config.ts` 并 `import` 使用 |
| 预约报「用户处于预约停权期」 | 7 天内爽约 2 次触发了停权 | 正常业务拦截；测试可执行 `UPDATE users SET suspended_until=NULL, no_show_count=0 WHERE id=1;` |
| 签到报「当前不在允许签到的时间范围内」 | 只在「开始前 15 分钟 ~ 结束时间」内允许签到 | 属于正常拦截，用临近开始的预约测试 |
| 统计/申诉管理接口 403 | 该接口要求 `role='college_admin'` | 用管理员 `id` 传 `adminId`，如 `?adminId=2` |
| 后台登录报「账号尚未设置密码」 | 没执行初始化脚本 | `cd server && npm run seed` |
| 后台登录成功但一刷新就退出 | `AUTH_SECRET` 每次重启都变 | 把 `AUTH_SECRET` 固定写入 `.env` |
| 刷新后台子路由 404 | Nginx 缺 SPA 兜底 | 用 `deploy/nginx.conf` 的 `try_files $uri $uri/ /index.html` |
| 后台白屏、控制台 404 | 静态文件没部署 | 把 `admin/` 内容拷到 `/var/www/zhiyue-admin`（见 `docs/deploy.md`） |
| 图片上传 500 `EPERM` | 目录不可写 | 确认 `STORAGE_LOCAL_DIR` 存在且进程有写权限，或改用 `s3` |

---

## 九、接口与文档

- 接口文档：[`docs/api.md`](docs/api.md)（预约、查询、签到、取消、统计、用户信用、申诉、AI，含参数、真实响应示例、错误码表）
- 数据库设计：[`docs/database.md`](docs/database.md)（表结构、索引、字段取值、设计取舍）
- AI 使用日志：[`docs/ai-log.md`](docs/ai-log.md)（26 条，含任务、提示词要点、采纳/驳回、发现的问题）
- **部署文档**：[`docs/deploy.md`](docs/deploy.md)（从空服务器到可访问，含环境变量清单与常见问题）
- **上线记录单**：[`docs/go-live-checklist.md`](docs/go-live-checklist.md)（六项任务状态、线上复核记录、截图清单、演示账号）

## 十、已知限制

1. 未接入微信登录（`wx.login` + `openid`），学生端仍固定 `userId=1`；管理后台已用账号密码登录。
2. 扫码签到用按钮模拟，没有真实二维码解析。
3. `completed` 状态不会自动流转（预约结束后需人工或后续定时任务置位）。
4. **手机端体验版在严格模式下仍报域名白名单错误**：request 合法域名已保存为 `https://zhiyue-tazg.onrender.com`，开发者工具内云端接口可用；手机端正常模式访问报 `request:fail url not in domain list`。答辩演示采用“电脑端开发者工具 + 手机体验版打开调试”的方式：手机扫码进入体验版后，点右上角【…】→【打开调试】，即可临时跳过域名校验；正式发布仍需配置已备案的 HTTPS 合法域名。
5. 对象存储的 `s3` 驱动未在真实桶上联调（无凭据），当前线上 `STORAGE_DRIVER=local`；按 `docs/deploy.md` 第 9 节配置后跑 `npm run storage:check` 自测。
6. 时段规则目前用于后台配置与展示，不参与预约创建的强制校验（硬性规则仍是 20 分钟粒度 / 3 小时上限 / 15 分钟间隔 / 开放时间）。
7. 尚未实现操作日志/审计日志（当前只有服务端 console 日志和示例 logs 页面）；并发专项测试覆盖 50 路同抢与 40 路重叠，规模有限，更高并发下的排队与响应时间未评估。

## 十一、自检与测试

后端自带两套冒烟测试，会真实读写数据库并在结束时清理测试数据：

```bash
cd server
npm test              # 60 条：学生端业务规则
npm run test:admin    # 47 条：登录鉴权、管理接口、上传、SPA 兜底
npm run verify:db     # 临时库从零执行 schema.sql + seed.sql
npm run storage:check # 对象存储上传/下载自检
npm run export:db -- ../database/zhiyue_export.sql   # 导出当前库结构 + 数据
```

输出末尾应看到 `===== 汇总：通过 60，失败 0 =====` 与 `===== 汇总：通过 47，失败 0 =====`。测试会把 `userId=1`、`3` 的停权状态与信用分恢复为初始值。

并发专项测试需要先以**测试库**启动后端，再在另一个终端运行（库名必须包含 `test` 或 `tmp`，脚本不会在正式库上执行）：

```bash
# 终端 A（测试库）
cd server
DB_NAME=zhiyue_test_tmp npm start

# 终端 B（仓库根目录，或另一个终端）
cd server
DB_NAME=zhiyue_test_tmp API_BASE=http://127.0.0.1:3000 npm run test:concurrency
```

Windows PowerShell 用 `$env:DB_NAME='zhiyue_test_tmp'; $env:API_BASE='http://127.0.0.1:3000'; npm run test:concurrency`。脚本模拟 50 路并发抢同一时段，以及 40 路并发抢两个重叠时段，断言每次只有 1 个预约成功、数据库只留 1 条占用记录。

规则边界专项测试（7 天内第 2 次爽约停权、申诉通过回补 5 分并解除停权），同样要求测试库：

```bash
cd server
DB_NAME=zhiyue_test_tmp API_BASE=http://127.0.0.1:3000 npm run test:boundaries
```

输出末尾应看到 `===== 规则边界专项汇总：通过 10，失败 0 =====`。

前端类型检查（可选，需临时安装 typescript）：

```bash
npx tsc --noEmit -p tsconfig.json
```

## 十二、仓库

- GitHub：<https://github.com/tt1199/campus-shared-space>
- 分支：`main`
- 归档标签：`a5-archive`（课程项目源码归档版本）
