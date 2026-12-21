# 智约 · 上线记录单（作业三）

> 记录日期：2026-12-19（2026-12-20 更新体验版与域名状态）
> 线上地址：<https://zhiyue-tazg.onrender.com/>
> 仓库：<https://github.com/tt1199/campus-shared-space>（分支 `main`）
> 部署方式：GitHub → Render（Node Web Service）→ TiDB Cloud（MySQL 兼容）
> 状态标记：`[x]` 已完成并验证　`[ ]` 未完成　`[N/A]` 不适用

---

## 0. 六项任务总览

| # | 任务 | 状态 | 证据 |
|---|---|---|---|
| 1 | 小程序体验版上传、扫码 | 体验版已上传（版本 1.0.0，二维码有效期至 2026-12-27）；request 合法域名已保存；手机端正常模式仍报 `url not in domain list`，答辩时在体验版右上角【…】→【打开调试】后演示 | `trial-version-qr.png`、`miniprogram-home.png`、`api-config.png` |
| 2 | 域名与证书 | 使用 Render 提供的 HTTPS 域名，证书由平台托管；未备案自有域名 | `render-live.png`、`admin-health.png` |
| 3 | 后端服务（云） | 已完成：Render Web Service，健康检查 200 | `render-live.png`、`render-deploy.png`、`cloud-health.png` |
| 4 | 云数据库 MySQL | 已完成：TiDB Cloud Starter，6 张表，TLS 连接 | `tidb-active.png`、`tidb-data.png` |
| 5 | 管理后台 | 已完成：与后端同域，子路由刷新不 404 | `admin-login.png`、`admin-subroute.png` |
| 6 | 对象存储 | 未完成：当前 `STORAGE_DRIVER=local` | `cloud-health.png`（`storageDriver:"local"`） |

---

## 演示账号（评审期间不得修改密码）

| 角色 | 账号 | 密码 | 权限 |
|---|---|---|---|
| 学生 | `TEST001` | `Zhiyue@2026` | 小程序端：预约、签到、取消、申诉、信用分 |
| 场地管理员 | `VENUE001` | `Zhiyue@2026` | 管理后台只读：预约列表、场地列表 |
| 学院管理员 | `ADMIN001` | `Zhiyue@2026` | 管理后台全部功能：统计、取消预约、场地增改、申诉审核、解除停权、时段规则 |

管理后台登录入口：<https://zhiyue-tazg.onrender.com/>（账号为上面的学号/工号）。
密码由 `npm run seed` 统一写入（`DEMO_PASSWORD` 可覆盖）。

---

## 初始化数据

| 数据表 | 迁移时记录数 | 线上复核（2026-12-20） |
|---|---:|---:|
| users | 4 | 4 |
| venues | 5 | 5 |
| time_slot_rules | 5 | 5 |
| reservations | 10 | 14 |
| check_ins | 1 | 1 |
| appeals | 2 | 2 |
| 合计 | 27 | 31 |

- [x] 场地 ≥ 3 个（实际 5 个）
- [x] 时段规则 5 条（08:00–21:00 分段）
- [x] 历史预约 ≥ 10 条（迁移时 10 条，复核时 11 条）
- [x] 外键孤立记录检查为 0

数据来源：`database/schema.sql`（6 张表）、`database/seed.sql` 与 `server/scripts/seed.js`。
线上复核入口：<https://zhiyue-tazg.onrender.com/api/admin/overview>（需管理员令牌）。

---

## 1. 微信小程序：体验版

- [x] `miniprogram/utils/config.ts` 的 `API_BASE` 已改为 `https://zhiyue-tazg.onrender.com`
- [x] 开发者工具中首页可正常编译与显示
- [x] 上传版本 `1.0.0` 成功
- [x] 微信公众平台设置为体验版（二维码有效期至 2026-12-27）
- [x] 微信公众平台 request 合法域名保存为 `https://zhiyue-tazg.onrender.com`（socket / upload / download 域名为空）
- [ ] 手机端体验版完成一次预约（严格模式尚未通过：`request:fail url not in domain list`；答辩演示使用体验版【…】→【打开调试】临时绕过，正式环境仍需配置已备案合法域名）

**截图**：

- `docs/screenshots/api-config.png`：`config.ts` 中 `API_BASE` 改为线上地址
- `docs/screenshots/miniprogram-home.png`：开发者工具中小程序首页显示正常
- `docs/screenshots/trial-version-qr.png`：体验版二维码（路径 `pages/index/index`，有效期至 2026-12-27）

**说明**：体验版已上传并设为体验版，request 合法域名已保存到微信公众平台。手机端体验版正常模式访问时仍出现 `request:fail url not in domain list`（域名 `zhiyue-tazg.onrender.com`），开发者工具中的云端预约与查询曾正常返回。按新的答辩要求，手机演示时在体验版右上角【…】→【打开调试】临时跳过域名校验；正式发布仍需配置已备案的 HTTPS 合法域名。

**备选：命令行上传**

先在微信开发者工具 → 设置 → 安全设置 中开启「服务端口」，然后执行：

```bat
cd <微信开发者工具安装目录>
cli.bat upload --project "<项目目录>\低保真原型" -v 1.0.0 -d "作业三 体验版"
```

未开启服务端口时，命令行会提示 `IDE service port disabled`。

---

## 2. 域名与证书

- [x] 使用 HTTPS 访问：`https://zhiyue-tazg.onrender.com`
- [x] 证书由 Render 平台签发与托管，HTTPS 可正常访问
- [x] 健康检查 HTTPS 返回 200
- [ ] 备案自有域名（未申请）
- [x] 微信公众平台配置 request 合法域名（`https://zhiyue-tazg.onrender.com`，已保存）

**截图**：

- `docs/screenshots/render-live.png`：Render 服务地址 `https://zhiyue-tazg.onrender.com`
- `docs/screenshots/admin-health.png`：HTTPS 健康检查返回 200

**说明**：本次未购买备案域名；云端访问使用 Render 提供的 HTTPS 域名，证书无需自行维护。自有域名与证书的后续步骤见 `docs/deploy.md` 附录 A。

---

## 3. 后端服务（Render）

- [x] Render Web Service 创建完成（Node，Free）
- [x] 分支 `main`，根目录 `server`
- [x] 构建命令 `npm install`，启动命令 `npm start`
- [x] 健康检查路径 `/api/health`
- [x] 自动部署（On Commit）
- [x] 最新部署提交 `0dbd7ba`，状态 `Deployed`
- [x] `/api/health` 返回 200，`database=1`，`nodeEnv=production`
- [x] 环境变量已配置（数据库、TLS、AUTH_SECRET、DEEPSEEK_API_KEY 等，值不入仓库）

**验证命令与结果**：

```bash
$ curl -s https://zhiyue-tazg.onrender.com/api/health
{"code":200,"message":"后端和数据库连接正常","database":1,"storageDriver":"local","nodeEnv":"production"}
```

**截图**：

- `docs/screenshots/render-live.png`：Render 服务 `Live` 状态与地址
- `docs/screenshots/render-deploy.png`：部署记录（`0dbd7ba` 部署成功）
- `docs/screenshots/cloud-health.png`：线上健康检查返回

**说明**：Render Free 实例闲置会休眠，首次访问需等待约 50 秒冷启动；每次提交 `main` 会自动触发部署。

---

## 4. 云数据库 MySQL（TiDB Cloud）

- [x] TiDB Cloud Starter 集群创建完成（MySQL 兼容协议）
- [x] 库名 `zhiyue`，6 张业务表创建成功
- [x] 迁移后核对记录数：users 4、venues 5、time_slot_rules 5、reservations 10、check_ins 1、appeals 2
- [x] 五项外键孤立记录检查均为 0
- [x] 启用 TLS 连接（`DB_SSL=true`，CA 证书 `server/certs/isrgrootx1.pem`）
- [ ] 云数据库自动备份策略（当前仅本地保留一份 `zhiyue_backup_20261214.sql`，不入库）

**截图**：

- `docs/screenshots/tidb-active.png`：TiDB Cloud 集群状态
- `docs/screenshots/tidb-data.png`：SQL Editor 中六张表的记录数

---

## 5. 管理后台

- [x] 管理后台页面已完成：概览、预约管理、场地管理、申诉审核、用户与信用、时段规则
- [x] history 路由 + SPA 兜底，刷新子路由不 404
- [x] 与后端同域（`/api`），无跨域问题
- [x] 线上可访问并登录成功
- [x] 线上 `GET /`、`GET /reservations` 均返回 200

**线上验证命令与结果（2026-12-19）**：

```bash
$ curl -s -o /dev/null -w "%{http_code}\n" https://zhiyue-tazg.onrender.com/
200
$ curl -s -o /dev/null -w "%{http_code}\n" https://zhiyue-tazg.onrender.com/reservations
200
$ curl -s https://zhiyue-tazg.onrender.com/reservations | grep -c 'id="app"'
1
```

登录与数据验证：

| 检查项 | 结果 |
|---|---|
| `POST /api/auth/login`（ADMIN001） | 200，角色 `college_admin` |
| `GET /api/admin/overview` | 200，预约 11 条、场地 5 个、学生 2 人 |
| `GET /api/admin/reservations?page=1&pageSize=3` | 200，返回 11 条预约 |

**截图**：

- `docs/screenshots/admin-login.png`：线上管理后台登录页
- `docs/screenshots/admin-subroute.png`：访问 `/reservations` 刷新后仍为后台页面（非 404）
- `docs/screenshots/admin-health.png`：健康检查

**说明**：本次部署在 Render 上，管理后台由 Express 同域托管（`admin/` 静态资源 + SPA 兜底）；`deploy/nginx.conf` 提供的是自建服务器（Nginx）方案，包含 `try_files` 与 `/api` 反代，本次未使用 Nginx。

---

## 6. 对象存储

- [ ] 创建对象存储桶并获取 AK/SK
- [ ] 配置 `STORAGE_DRIVER=s3` 与 `STORAGE_S3_*`
- [ ] `npm run storage:check` 通过
- [ ] 管理后台上传场地图片并写入 `venues.image_url`

**当前状态**：线上 `storageDriver` 为 `local`（见 `cloud-health.png`），图片保存在服务器本地目录；对象存储驱动代码已实现（`server/src/storage/index.js`，S3 兼容预签名直传），尚未接入真实桶。

---

## 6.1 补充验证（2026-12-21）

- 在 TiDB Cloud 临时测试库中重跑 `npm test`（60 条）与 `npm run test:admin`（47 条），共 107 条断言全部通过。
- 新增并发专项测试 `npm run test:concurrency`：50 路并发抢同一时段 → 1 个 201、49 个 409，数据库占用 1 行；40 路并发抢两个重叠时段（14:00-14:40 / 14:20-15:00）→ 1 个 201、39 个 409，数据库占用 1 行。原始输出见交付包 `补充测试/并发专项测试-正式.txt`。
- 新增规则边界专项 `npm run test:boundaries`：两次爽约 → 停权；停权用户预约 403；爽约申诉通过 → 信用分从 90 回到 95、爽约次数减 1、解除停权；10 条断言全部通过。原始输出见交付包 `补充测试/规则边界专项-正式.txt`。
- 修复了一个并发问题：冲突查询原来只做普通 `SELECT`，在 TiDB 默认 RR 下会读到事务快照，导致 50 路并发出现 10 条成功；冲突查询追加 `FOR UPDATE` 后只成功 1 条。

---

## 截图清单

| 文件 | 内容 |
|---|---|
| `github.png` | GitHub 仓库 |
| `render-live.png` | Render 服务状态与线上地址 |
| `render-deploy.png` | Render 部署记录（`0dbd7ba`） |
| `cloud-health.png` | 线上 `/api/health` 返回 |
| `tidb-active.png` | TiDB Cloud 集群状态 |
| `tidb-data.png` | TiDB 六张表记录数 |
| `api-config.png` | 小程序 `API_BASE` 配置为线上地址 |
| `miniprogram-home.png` | 小程序首页在开发者工具中显示 |
| `admin-login.png` | 线上管理后台登录页 |
| `admin-subroute.png` | 管理后台子路由刷新 |
| `admin-health.png` | 线上健康检查（HTTPS） |
| `trial-version-qr.png` | 小程序体验版 1.0.0 二维码（有效期至 2026-12-27） |

---

## 7. 评审签到表

| 项 | 结果 | 记录人 | 时间 |
|---|---|---|---|
| 管理后台可打开并登录 | | | |
| 概览统计有数据（非空） | | | |
| 预约管理可筛选与取消 | | | |
| 场地管理可上传图片 | | | |
| 申诉审核可通过/驳回 | | | |
| 用户信用分与停权展示正确 | | | |
| 时段规则 5 条 | | | |
| 接口健康检查 200 | | | |
| 刷新子路由不 404 | | | |
| 小程序体验版扫码（未发布） | | | |
