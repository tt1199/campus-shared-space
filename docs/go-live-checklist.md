# 智约 · 上线记录单（作业三）

> 用途：逐项记录部署与验收证据，评审可照此复现。
> 填写规则：每项勾选后附一句证据（命令输出摘要或截图文件名）。
> 状态标记：`[x]` 已完成并验证　`[ ]` 待执行　`[N/A]` 本次不做（需写明原因与影响）

---

## 0. 总览

| # | 项目 | 状态 | 证据位置 |
|---|---|---|---|
| 1 | 小程序体验版上传与扫码 | `[ ]` 待执行（需你的 AppID） | 第 1 段 |
| 2 | 域名与 HTTPS 证书 | `[N/A]` 本次不做 | 第 2 段 |
| 3 | 后端部署到云服务器 | `[ ]` 待执行（需云主机） | 第 3 段 |
| 4 | 云数据库 MySQL | `[ ]` 待执行（需云数据库/云主机） | 第 4 段 |
| 5 | 管理后台 + Nginx + 反代 | `[x]` 本地已验证，待上云 | 第 5 段 |
| 6 | 对象存储 | `[ ]` 待你配置桶（代码与自检脚本已就绪） | 第 6 段 |

> **本地已验证的工程件**（这些不是"待办"，是已经能跑的东西）：
> `admin/` 管理后台（6 个页面、history 路由、SPA 兜底）、`deploy/nginx.conf`、`deploy/ecosystem.config.js`、`deploy/zhiyue-api.service`、`deploy/deploy.sh`、登录鉴权（学生/场地管理员/学院管理员三角色）、对象存储适配层（local 已验证 / s3 预签名）、初始化数据（5 场地 + 5 时段规则 + 10 历史预约）。
> 回归结果：`npm test` 60 条 + `npm run test:admin` 44 条，**共 104 条断言全部通过**。

### 演示账号（评审期间不得修改密码）

| 角色 | 账号 | 密码 | 能做什么 |
|---|---|---|---|
| 学生 | `TEST001` | `Zhiyue@2026` | 小程序端预约、签到、取消、申诉、看信用分 |
| 场地管理员 | `VENUE001` | `Zhiyue@2026` | 管理后台查看预约/场地（不能增删场地、不能审核申诉） |
| 学院管理员 | `ADMIN001` | `Zhiyue@2026` | 管理后台全部功能：统计、预约取消、场地增改、申诉审核、解除停权、时段规则 |

密码由 `npm run seed` 统一设置（`DEMO_PASSWORD` 可覆盖）。若已改过库，重跑 `npm run seed` 可恢复为文档值。

---

## 1. 微信小程序：体验版

- [ ] `miniprogram/utils/config.ts` 的 `API_BASE` 已改为可访问地址
- [ ] 开发者工具「上传」成功，版本号 `1.0.0`
- [ ] 微信公众平台已设为体验版
- [ ] 体验成员已添加非本组成员
- [ ] 非本组成员扫码可打开并完成一次预约

**执行步骤**（需你在自己的微信开发者工具里操作）：

```text
1. 打开 微信开发者工具 → 导入 低保真原型/ → 确认 AppID 是你自己的
2. 修改 miniprogram/utils/config.ts:
      export const API_BASE = 'http://<你的服务器IP>'      // 有域名则 https://<域名>
3. 工具栏「上传」→ 版本号 1.0.0 → 备注「作业三 体验版」
4. 微信公众平台 → 管理 → 版本管理 → 选为体验版
5. 成员管理 → 体验成员 → 添加非本组同学
6. 生成体验版二维码 → 截图保存
```

**证据（截图位）**：

- [ ] 截图 1：开发者工具上传成功提示 → `docs/screenshots/01-upload-success.png`
- [ ] 截图 2：体验版二维码 → `docs/screenshots/02-trial-qr.png`
- [ ] 截图 3：非本组成员手机打开首页 → `docs/screenshots/03-trial-open.png`

**已知限制**：无域名时，体验版会因"合法域名"校验打不开（见第 2 段）。此时只能用真机调试（局域网 IP + 勾选"不校验合法域名"）替代，这一条会被扣分，原因是域名未做。

---

## 2. 域名与证书

- [N/A] 本次不做（按你的要求）

**原因**：域名需实名并在国内服务器完成 ICP 备案，周期通常 1–3 周，超出作业时间窗。
**影响**：

1. 小程序**体验版无法通过扫码打开**（体验版强制 HTTPS 合法域名），只能用开发者工具/真机调试演示。
2. 管理后台只能以 `http://<IP>` 访问，浏览器地址栏会显示"不安全"。

**后续要补时**（配置已预留在 `deploy/nginx.conf` 末尾注释）：

- [ ] 域名 A 记录指向服务器
- [ ] `certbot --nginx -d <域名>` 签发证书
- [ ] `certbot renew --dry-run` 演练续期通过
- [ ] 小程序后台配置 request 合法域名
- [ ] 截图：证书详情、到期时间、小程序后台白名单

**截图位**：`docs/screenshots/10-cert.png`、`docs/screenshots/11-domain-whitelist.png`

---

## 3. 后端服务（云服务器）

- [ ] 云主机开通（Ubuntu 22.04，2C2G 起）
- [ ] 安全组放行 22 / 80，**不**放行 3000、3306
- [ ] Node 20 / Nginx / MySQL 安装完成
- [ ] `timedatectl` 时区为 `Asia/Shanghai`
- [ ] `.env` 已配置（`AUTH_SECRET` 用 `openssl rand -hex 32` 生成）
- [ ] `npm ci --omit=dev && npm run migrate && npm run seed` 执行成功
- [ ] systemd 服务 `zhiyue-api` 处于 `active (running)` 且开机自启
- [ ] `curl http://127.0.0.1:3000/api/health` 返回 `code:200`

**验证命令与期望输出**：

```bash
$ systemctl is-enabled zhiyue-api && systemctl is-active zhiyue-api
enabled
active

$ curl -s http://127.0.0.1:3000/api/health
{"code":200,"message":"后端和数据库连接正常","database":1,"storageDriver":"s3","nodeEnv":"production"}
```

**证据（截图位）**：

- [ ] `docs/screenshots/20-ssh-uname.png`（`uname -a` + `timedatectl`）
- [ ] `docs/screenshots/21-npm-migrate-seed.png`（迁移与初始化输出）
- [ ] `docs/screenshots/22-systemctl-status.png`（服务运行状态）
- [ ] `docs/screenshots/23-health.png`（健康检查返回）

---

## 4. 云数据库 MySQL

- [ ] MySQL 8 已安装并开机自启（或使用云数据库实例）
- [ ] `zhiyue` 库与 6 张表创建成功
- [ ] 使用非 root 专用账号 `zhiyue`（仅 DML 权限）
- [ ] 3306 未对公网开放（`bind-address = 127.0.0.1` 或安全组限制）
- [ ] 数据已初始化：≥3 场地、5 时段规则、10 条历史预约
- [ ] 备份任务已配置（`/etc/cron.d/zhiyue-backup`）

**验证命令与期望输出**：

```bash
$ mysql -u zhiyue -p -e "SELECT COUNT(*) AS venues FROM zhiyue.venues; SELECT COUNT(*) AS slots FROM zhiyue.time_slot_rules; SELECT COUNT(*) AS reservations FROM zhiyue.reservations;"
venues: 5
slots: 5
reservations: 10

$ ss -lntp | grep 3306
LISTEN 0 151 127.0.0.1:3306        # 只监听本机，公网不可达
```

**证据（截图位）**：

- [ ] `docs/screenshots/30-mysql-tables.png`（`SHOW TABLES`）
- [ ] `docs/screenshots/31-data-counts.png`（三项计数）
- [ ] `docs/screenshots/32-bind-address.png`（监听地址）
- [ ] `docs/screenshots/33-backup-file.png`（`ls -lh /var/backups/zhiyue/`）

---

## 5. 管理后台（Nginx 托管 + 同域反代 + 刷新不 404）

- [x] 管理后台已完成并本地验证（6 页面 + history 路由）
- [x] SPA 兜底由后端 `app.js` 与 `deploy/nginx.conf` 双重保证
- [x] 接口走同域 `/api`，无跨域
- [ ] 已上云：`/var/www/zhiyue-admin` 部署完成
- [ ] 公网访问 `http://<IP>/` 打开登录页
- [ ] 刷新 `http://<IP>/reservations` 仍返回页面（非 404）
- [ ] 浏览器控制台无 CORS 报错

**本地已验证的证据**（可复现）：

```text
$ npm run test:admin
PASS  子路由刷新返回页面 -> 200  期望=200 实际=200
PASS  子路由返回 HTML          期望=true 实际=true
PASS  返回的是管理后台入口      期望=true 实际=true
PASS  静态样式可访问            期望=200 实际=200
PASS  接口 404 仍是 JSON        期望=true 实际=true
===== 汇总：通过 44，失败 0 =====
```

**上云后验证命令与期望输出**：

```bash
$ curl -s -o /dev/null -w "%{http_code}\n" http://<IP>/
200
$ curl -s -o /dev/null -w "%{http_code}\n" http://<IP>/reservations
200
$ curl -s http://<IP>/reservations | grep -c 'id="app"'
1
$ curl -s -o /dev/null -w "%{http_code}\n" http://<IP>/style.css
200
```

**反代配置（需截图）**：

- [ ] `docs/screenshots/40-nginx-site.png`（`sites-available/zhiyue.conf` 的 `location /` 与 `location /api/`）
- [ ] `docs/screenshots/41-nginx-test.png`（`nginx -t` 输出）
- [ ] `docs/screenshots/42-admin-login.png`（公网登录成功）
- [ ] `docs/screenshots/43-subroute-refresh.png`（地址栏 `/reservations` 刷新后正常）
- [ ] `docs/screenshots/44-console.png`（F12 Console 无红色报错）

**管理后台功能清单（可逐项点）**：

| 页面 | 路径 | 能做什么 |
|---|---|---|
| 概览 | `/` | 8 项统计卡片、今日预约列表 |
| 预约管理 | `/reservations` | 状态筛选、关键字搜索、分页、管理员取消 |
| 场地管理 | `/venues` | 场地列表、上下架、上传图片（走对象存储） |
| 申诉审核 | `/appeals` | 待审列表、通过/驳回并填写意见 |
| 用户与信用 | `/users` | 信用分、爽约次数、停权状态、解除停权 |
| 时段规则 | `/slots` | 5 条规则展示与启停 |

---

## 6. 对象存储

- [ ] 已创建桶并获取 AK/SK
- [ ] `.env` 设置 `STORAGE_DRIVER=s3` 及 `STORAGE_S3_*`
- [ ] 桶已配置 CORS（允许管理后台域名 PUT/GET）
- [ ] `npm run storage:check` 输出 `PUT 状态：200` 与 `[ok] 对象可访问`
- [ ] 管理后台上传场地图片成功，`venues.image_url` 存的是 URL 而非二进制
- [ ] 数据库表结构确认**没有** blob/longblob 字段

**验证命令与期望输出**：

```bash
$ npm run storage:check
存储驱动：s3
保存结果：{ "mode": "presigned", "key": "202612/xxx.png", ... }
PUT 状态：200
GET 状态：200
[ok]   对象可访问

$ mysql -u zhiyue -p -e "SELECT id, image_url FROM zhiyue.venues WHERE image_url IS NOT NULL LIMIT 3;"
+----+------------------------------------------------------+
| id | image_url                                            |
+----+------------------------------------------------------+
|  1 | https://<桶域名>/202612/1765xxxx-abc123.png          |
+----+------------------------------------------------------+

$ mysql -u zhiyue -p -e "SELECT TABLE_NAME, COLUMN_NAME, DATA_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA='zhiyue' AND DATA_TYPE LIKE '%blob%';"
Empty set   # 二进制没有入库
```

**证据（截图位）**：

- [ ] `docs/screenshots/50-bucket-config.png`（桶与 CORS 配置）
- [ ] `docs/screenshots/51-storage-check.png`（自检输出）
- [ ] `docs/screenshots/52-upload-in-admin.png`（后台上传成功 + 缩略图）
- [ ] `docs/screenshots/53-db-url.png`（库里存的是 URL）

**说明**：本地 `local` 驱动已端到端验证（上传→落盘→HTTP 200 可访问→写回 `venues.image_url`），S3 驱动代码与自检脚本就绪，需你用真实桶跑一次 `npm run storage:check` 才算完成本项。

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
| 小程序体验版扫码（若完成第 1 段） | | | |
| 接口健康检查 200 | | | |
| 刷新子路由不 404 | | | |
