# 智约 · 部署文档（从空服务器到可访问）

> 适用：Ubuntu 22.04 / 24.04（Debian 12 亦可，命令基本一致）
> 目标：一台公网服务器上跑通 **MySQL + Node 后端 + Nginx 托管管理后台**，管理后台与 `/api` 同域。
> 本次范围：**不申请备案域名与自有证书**。云端部署使用 Render 提供的 HTTPS 域名（见附录 B）；自建服务器方案见正文，若后续要加自有域名，见文末附录 A，配置已预留在 `deploy/nginx.conf`。

---

## 0. 部署后长什么样

```text
公网 http://<服务器IP>/
        │
        ├── /               → Nginx 托管 admin/（history 路由，刷新不 404）
        ├── /api/*          → 反代到 127.0.0.1:3000（Node/Express）
        ├── /uploads/*      → 反代到 Node（local 驱动时才用；用对象存储则不经过这里）
        └── /healthz        → 反代到 /api/health
                              Node ──▶ MySQL 8.4（本机 3306）
                                └────▶ DeepSeek API（HTTPS 出网）
                                └────▶ 对象存储（可选，S3 兼容）
```

---

## 1. 服务器准备

| 项 | 建议 |
|---|---|
| 规格 | 2 核 2G 起（MySQL + Node 同机） |
| 系统 | Ubuntu 22.04 LTS |
| 安全组/防火墙 | 放行 **22**（SSH）、**80**（HTTP）；不对外开放 3000/3306 |
| 登录 | `ssh root@<服务器IP>`（或普通用户 + sudo） |

```bash
# 以 root 为例
apt update && apt upgrade -y
timedatectl set-timezone Asia/Shanghai     # 重要：时间统一，避免"差 8 小时"类问题
timedatectl
```

> 时区必须是 `Asia/Shanghai`。本项目所有 `DATETIME` 都按本地时间存取，服务器时区错了，预约时间和统计会整体偏移。

---

## 2. 安装运行时

```bash
# ---- Node.js 20 LTS ----
curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
apt install -y nodejs
node -v && npm -v

# ---- MySQL 8 ----
apt install -y mysql-server
systemctl enable --now mysql
mysql --version

# ---- Nginx / 工具 ----
apt install -y nginx git rsync curl
systemctl enable --now nginx
```

MySQL 安全初始化（设置 root 密码、移除匿名用户）：

```bash
mysql_secure_installation
```

---

## 3. 建库与建表

```bash
cd /opt
git clone <你的仓库地址> zhiyue          # 或 scp 上传项目压缩包后解压
cd /opt/zhiyue

# 建库（schema.sql 里的 USE zhiyue 需要库已存在）
mysql -u root -p -e "CREATE DATABASE IF NOT EXISTS zhiyue CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;"
mysql -u root -p zhiyue < database/schema.sql
mysql -u root -p zhiyue < database/seed.sql
```

> `schema.sql` 建 6 张表（users / venues / time_slot_rules / reservations / check_ins / appeals）。
> `seed.sql` 是可选的静态演示数据；后面 `npm run seed` 会补齐账号密码、5 条时段规则和 10 条历史预约（幂等）。

---

## 4. 配置后端环境变量

```bash
cd /opt/zhiyue/server
cp .env.example .env
chmod 600 .env
nano .env
```

### 环境变量清单

| 变量 | 必填 | 示例（占位符） | 说明 |
|---|---|---|---|
| `NODE_ENV` | 是 | `production` | 生产环境标记 |
| `PORT` | 否 | `3000` | Node 监听端口，只绑本机由 Nginx 反代 |
| `AUTH_SECRET` | **是** | `<openssl rand -hex 32 的输出>` | 登录令牌签名密钥；换掉后所有已登录会话失效 |
| `DB_HOST` | 是 | `127.0.0.1` | 同机部署写 127.0.0.1 |
| `DB_PORT` | 是 | `3306` | |
| `DB_USER` | 是 | `zhiyue` | 建议专用账号，不要用 root |
| `DB_PASSWORD` | 是 | `<数据库密码>` | 不提交仓库 |
| `DB_NAME` | 是 | `zhiyue` | |
| `DB_SSL` | 否 | `false` / `true` | 云数据库（如 TiDB Cloud）需 `true` |
| `DB_SSL_CA` | 否 | `certs/isrgrootx1.pem` | CA 证书路径，相对于 `server/` |
| `DEEPSEEK_API_KEY` | AI 功能必填 | `<DeepSeek 密钥>` | 缺失时 `/api/ai/*` 返回 500 |
| `DEEPSEEK_BASE_URL` | 否 | `https://api.deepseek.com` | |
| `STORAGE_DRIVER` | 是 | `local` 或 `s3` | 本地目录 / 对象存储 |
| `STORAGE_LOCAL_DIR` | 否 | `/opt/zhiyue/server/uploads` | `local` 驱动的落盘目录 |
| `STORAGE_PUBLIC_BASE` | 否 | `http://<服务器IP>` | 生成图片绝对地址用；留空则用相对路径 `/uploads/...` |
| `STORAGE_S3_ENDPOINT` | s3 时必填 | `https://cos.ap-guangzhou.myqcloud.com` | S3 兼容端点 |
| `STORAGE_S3_BUCKET` | s3 时必填 | `<桶名>` | |
| `STORAGE_S3_REGION` | 否 | `ap-guangzhou` | 部分厂商可写 `us-east-1` |
| `STORAGE_S3_ACCESS_KEY` | s3 时必填 | `<AccessKey>` | |
| `STORAGE_S3_SECRET_KEY` | s3 时必填 | `<SecretKey>` | |
| `STORAGE_S3_PUBLIC_BASE` | 否 | `https://<桶域名>` | 浏览器访问图片的前缀 |
| `DEMO_PASSWORD` | 否 | `Zhiyue@2026` | `npm run seed` 给三个演示账号设的密码 |

生成密钥并写入：

```bash
SECRET=$(openssl rand -hex 32)
sed -i "s|^AUTH_SECRET=.*|AUTH_SECRET=${SECRET}|" .env
grep -c "AUTH_SECRET=${SECRET}" .env
```

### 建一个专用数据库账号（推荐）

```sql
CREATE USER 'zhiyue'@'127.0.0.1' IDENTIFIED BY '<数据库密码>';
GRANT SELECT, INSERT, UPDATE, DELETE ON zhiyue.* TO 'zhiyue'@'127.0.0.1';
FLUSH PRIVILEGES;
```

---

## 5. 安装依赖、迁移、初始化数据

```bash
cd /opt/zhiyue/server
npm ci --omit=dev
npm run migrate      # 补齐 people / password_hash / image_url 列与 time_slot_rules 表
npm run seed         # 三个演示账号 + 5 条时段规则 + 补足 10 条历史预约（幂等）
npm run verify:db    # 可选：临时库从零建表，验证 schema.sql 与 seed.sql 可用
```

`npm run seed` 会打印：

```text
[ok]   账号 TEST001（student）密码 Zhiyue@2026
[ok]   账号 VENUE001（venue_admin）密码 Zhiyue@2026
[ok]   账号 ADMIN001（college_admin）密码 Zhiyue@2026
初始化完成： {"users":3,"venues":5,"slots":5,"reservations":10}
```

---

## 6. 启动后端（systemd 开机自启）

```bash
# 建运行用户，避免 root 跑 Node
useradd -r -s /usr/sbin/nologin zhiyue || true
chown -R zhiyue:zhiyue /opt/zhiyue/server
mkdir -p /opt/zhiyue/server/logs /opt/zhiyue/server/uploads
chown -R zhiyue:zhiyue /opt/zhiyue/server/logs /opt/zhiyue/server/uploads

cp /opt/zhiyue/deploy/zhiyue-api.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now zhiyue-api
systemctl status zhiyue-api --no-pager

# 看日志
journalctl -u zhiyue-api -f
```

**先本机自测，再上 Nginx：**

```bash
curl -s http://127.0.0.1:3000/api/health
# {"code":200,"message":"后端和数据库连接正常","database":1,"storageDriver":"local","nodeEnv":"production"}
```

> 备选：用 PM2 代替 systemd —— `npm i -g pm2 && pm2 start deploy/ecosystem.config.js --env production && pm2 save && pm2 startup`。
> 两者只能选一个，不要同时跑，否则 3000 端口冲突。

---

## 7. 部署管理后台（静态文件 + Nginx）

管理后台是**零构建单页应用**，`admin/` 目录就是发布产物，不需要 `npm build`。

```bash
mkdir -p /var/www/zhiyue-admin
rsync -a --delete /opt/zhiyue/admin/ /var/www/zhiyue-admin/
chown -R www-data:www-data /var/www/zhiyue-admin

cp /opt/zhiyue/deploy/nginx.conf /etc/nginx/sites-available/zhiyue.conf
ln -sf /etc/nginx/sites-available/zhiyue.conf /etc/nginx/sites-enabled/zhiyue.conf
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl reload nginx
```

`deploy/nginx.conf` 的三个关键点：

```nginx
# 1) SPA 兜底：/reservations 这类前端路由刷新不会 404
location / { try_files $uri $uri/ /index.html; }

# 2) 接口同域反代，浏览器不产生跨域请求
location /api/ { proxy_pass http://127.0.0.1:3000; proxy_set_header Host $host; }

# 3) 入口文件禁缓存，避免发版后仍加载旧 index.html
location = /index.html { add_header Cache-Control "no-store, no-cache, must-revalidate"; }
```

---

## 8. 部署验证清单（逐条跑，全部通过才算上线）

```bash
IP=<服务器公网IP>

# 1 健康检查
curl -s http://$IP/api/health

# 2 管理后台首页
curl -s -o /dev/null -w "%{http_code}\n" http://$IP/

# 3 子路由刷新不 404（SPA 兜底）
curl -s -o /dev/null -w "%{http_code}\n" http://$IP/reservations
curl -s http://$IP/reservations | grep -c 'id="app"'

# 4 静态资源
curl -s -o /dev/null -w "%{http_code}\n" http://$IP/style.css
curl -s -o /dev/null -w "%{http_code}\n" http://$IP/app.js

# 5 登录接口（返回 token 即通）
curl -s -X POST http://$IP/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"account":"ADMIN001","password":"Zhiyue@2026"}' | head -c 300

# 6 带令牌访问管理接口
TOKEN=$(curl -s -X POST http://$IP/api/auth/login -H "Content-Type: application/json" \
  -d '{"account":"ADMIN001","password":"Zhiyue@2026"}' | sed -n 's/.*"token":"\([^"]*\)".*/\1/p')
curl -s http://$IP/api/admin/overview -H "Authorization: Bearer $TOKEN" | head -c 300

# 7 未登录必须 401
curl -s -o /dev/null -w "%{http_code}\n" http://$IP/api/admin/overview

# 8 学生账号访问管理接口必须 403
STOKEN=$(curl -s -X POST http://$IP/api/auth/login -H "Content-Type: application/json" \
  -d '{"account":"TEST001","password":"Zhiyue@2026"}' | sed -n 's/.*"token":"\([^"]*\)".*/\1/p')
curl -s -o /dev/null -w "%{http_code}\n" http://$IP/api/admin/overview -H "Authorization: Bearer $STOKEN"
```

本机回归测试（全部 107 条断言）：

```bash
cd /opt/zhiyue/server
npm test          # 60 条：学生端业务规则
npm run test:admin # 47 条：鉴权、管理接口、上传、SPA 兜底
```

---

## 9. 对象存储（`STORAGE_DRIVER=s3`）

默认 `local` 已能跑通（图片存服务器磁盘，`/uploads/xxx.png` 可直接访问，数据库只存 URL）。
要满足"使用云服务对象存储"，切到 S3 兼容驱动即可，**代码不需要改**：

```bash
nano /opt/zhiyue/server/.env
# STORAGE_DRIVER=s3
# STORAGE_S3_ENDPOINT=...
# STORAGE_S3_BUCKET=...
# STORAGE_S3_ACCESS_KEY=...
# STORAGE_S3_SECRET_KEY=...
# STORAGE_S3_PUBLIC_BASE=https://<桶访问域名>
systemctl restart zhiyue-api

npm run storage:check   # 会真实 PUT 一个 1x1 PNG，再 GET 校验可访问
```

预期输出：

```text
存储驱动：s3
保存结果： { "mode": "presigned", ... }
PUT 状态：200
GET 状态：200
[ok]   对象可访问
```

**桶的 CORS 必须允许管理后台域名**（浏览器直传要发 PUT）：

```json
[
  {
    "AllowedOrigins": ["http://<服务器IP>", "http://127.0.0.1:3000"],
    "AllowedMethods": ["PUT", "GET"],
    "AllowedHeaders": ["*"],
    "MaxAgeSeconds": 3600
  }
]
```

上传流程（三种驱动一致）：

```text
管理后台选图 → POST /api/uploads (base64)
   ├─ local：后端落盘 → 返回 /uploads/xxx.png
   └─ s3   ：后端签发预签名 PUT → 返回 uploadUrl + 公网 url
             → 浏览器 PUT 到对象存储 → 后端只保存 url 字符串
```

---

## 10. 小程序端（体验版）

> 体验版上传需在微信开发者工具中使用项目 AppID 操作。步骤：

1. 修改 `miniprogram/utils/config.ts` 的 `API_BASE`：
   - 若还没有域名：只能**真机调试**（手机与电脑同一局域网，填 `http://<电脑局域网IP>:3000`，并在开发者工具勾选"不校验合法域名"）。
   - 若有域名：填 `https://<域名>`，并在小程序后台配置 request 合法域名。
2. 开发者工具 → 上传 → 填版本号 `1.0.0` 与备注。
3. 微信公众平台 → 管理 → 版本管理 → 提交审核 / 选为体验版。
4. 体验版二维码生成后，把**非项目成员**加为体验成员再扫码。

**没有域名时体验版打不开的原因**：小程序体验版强制校验 HTTPS 合法域名，`http://IP` 不在白名单里，无法用于体验版。这是域名与证书被排除后必然的取舍，属于已知限制，记录在 `docs/go-live-checklist.md` 第 2 段。

---

## 11. 备份与恢复

```bash
# 每天 3:10 备份，保留 7 天
cat > /etc/cron.d/zhiyue-backup <<'EOF'
10 3 * * * root mkdir -p /var/backups/zhiyue && mysqldump -u zhiyue -p'<数据库密码>' --single-transaction zhiyue | gzip > /var/backups/zhiyue/zhiyue-$(date +\%F).sql.gz && find /var/backups/zhiyue -name '*.sql.gz' -mtime +7 -delete
EOF

# 立即备份一次
mysqldump -u zhiyue -p --single-transaction zhiyue | gzip > /var/backups/zhiyue/manual-$(date +%F-%H%M).sql.gz
ls -lh /var/backups/zhiyue/

# 恢复
gunzip -c /var/backups/zhiyue/zhiyue-2026-12-12.sql.gz | mysql -u zhiyue -p zhiyue
```

上传目录也要备份（若用 `local` 驱动）：

```bash
tar czf /var/backups/zhiyue/uploads-$(date +%F).tar.gz -C /opt/zhiyue/server uploads
```

---

## 12. 常见问题

| 现象 | 原因 | 处理 |
|---|---|---|
| `502 Bad Gateway` | Node 没起或崩了 | `systemctl status zhiyue-api`、`journalctl -u zhiyue-api -n 100` |
| 管理后台白屏，控制台 404 | 静态文件没拷到 `/var/www/zhiyue-admin` | 重跑 `rsync` 并确认 `index.html` 存在 |
| 刷新 `/reservations` 404 | Nginx 缺 `try_files` | 确认用的是 `deploy/nginx.conf` |
| 登录报"账号尚未设置密码" | 没跑 `npm run seed` | `npm run seed` 后重试 |
| 登录成功但刷新就退出 | `AUTH_SECRET` 每次重启都变 | 把 `AUTH_SECRET` 固定写进 `.env` |
| 图片 404 | `local` 驱动目录不对/被清 | 检查 `STORAGE_LOCAL_DIR` 与 `/uploads` 反代 |
| S3 上传 403 | AK/SK 或校验错 | 确认区域/端点/桶名；`npm run storage:check` 有具体状态码 |
| 浏览器直传 CORS 报错 | 桶未配 CORS | 按第 9 节 JSON 配置 |
| 时间整体差 8 小时 | 服务器时区不是 Asia/Shanghai | `timedatectl set-timezone Asia/Shanghai` 后重启服务 |
| `EADDRINUSE :3000` | systemd 与 PM2 同时跑 | 二选一，`systemctl stop zhiyue-api` 或 `pm2 delete zhiyue-api` |
| 端口 3000 外网打不开 | 安全组没放开 / Node 没监听 | 正常设计：只让 Nginx 转发，不要暴露 3000 |

---

## 13. 谁都能重部署：最小步骤汇总

```bash
# 1 系统
apt update && apt install -y nodejs npm mysql-server nginx git rsync curl
timedatectl set-timezone Asia/Shanghai

# 2 代码与数据库
cd /opt && git clone <仓库> zhiyue && cd zhiyue
mysql -u root -p -e "CREATE DATABASE IF NOT EXISTS zhiyue CHARACTER SET utf8mb4;"
mysql -u root -p zhiyue < database/schema.sql

# 3 环境变量
cd server && cp .env.example .env && nano .env    # 填 DB_PASSWORD / AUTH_SECRET / DEEPSEEK_API_KEY

# 4 依赖与数据
npm ci --omit=dev && npm run migrate && npm run seed

# 5 服务
cp ../deploy/zhiyue-api.service /etc/systemd/system/ && systemctl enable --now zhiyue-api

# 6 管理后台
mkdir -p /var/www/zhiyue-admin && rsync -a --delete ../admin/ /var/www/zhiyue-admin/
cp ../deploy/nginx.conf /etc/nginx/sites-available/zhiyue.conf && ln -sf /etc/nginx/sites-available/zhiyue.conf /etc/nginx/sites-enabled/ && nginx -t && systemctl reload nginx

# 7 验证
curl -s http://127.0.0.1/api/health
```

---

## 附录 A：以后要加域名与 HTTPS

```bash
apt install -y certbot python3-certbot-nginx
# 域名已解析到本机 A 记录后：
certbot --nginx -d your-domain.example.com
systemctl status certbot.timer     # 自动续期
certbot renew --dry-run            # 演练续期
```

然后取消 `deploy/nginx.conf` 末尾 443 段的注释，填证书路径，`nginx -t && systemctl reload nginx`。
小程序后台把 `https://your-domain.example.com` 加入 request 合法域名，`API_BASE` 改成该域名。

---

## 附录 B：Render + TiDB Cloud 云端部署记录（2026-12-19）

### B.1 云端部署架构

本项目采用 Render + TiDB Cloud Starter 的云端部署方案。

- 代码托管：GitHub
- 代码仓库：https://github.com/tt1199/campus-shared-space
- 部署平台：Render
- 运行环境：Node.js 24
- 后端框架：Express 5
- 数据库：TiDB Cloud Starter
- 数据库兼容协议：MySQL
- 数据库名称：zhiyue
- 区域：Render Singapore、TiDB AWS Tokyo

### B.2 Render 后端部署配置

- 服务名称：zhiyue
- 服务类型：Node Web Service
- 部署分支：main
- 根目录：server
- 构建命令：npm install
- 启动命令：npm start
- 健康检查路径：/api/health
- 服务计划：Free
- 自动部署：On Commit

Render 环境变量（值不写入仓库）：

| 变量 | 说明 |
|---|---|
| `NODE_ENV` | `production` |
| `PORT` | 由 Render 注入 |
| `DB_HOST` / `DB_PORT` | TiDB Cloud 连接地址与 4000 端口 |
| `DB_USER` / `DB_PASSWORD` / `DB_NAME` | TiDB 账号、密码、`zhiyue` |
| `DB_SSL` | `true`（TiDB Cloud 要求 TLS） |
| `DB_SSL_CA` | `certs/isrgrootx1.pem`（仓库内已附） |
| `AUTH_SECRET` | 登录令牌签名密钥（随机长字符串） |
| `DEEPSEEK_API_KEY` | DeepSeek 密钥 |
| `STORAGE_DRIVER` | `local`（对象存储尚未接入） |

从零复现步骤：

1. Fork / 推送仓库到 GitHub；
2. Render → New → Web Service → 连接仓库，选择分支 `main`，Root Directory 填 `server`；
3. Build Command 填 `npm install`，Start Command 填 `npm start`，Health Check Path 填 `/api/health`；
4. 在 Environment 中按上表填写环境变量；
5. 在 TiDB Cloud 创建集群，导入 `database/schema.sql` 与 `database/seed.sql`（或运行 `npm run seed`）；
6. 部署完成后访问 `https://<服务名>.onrender.com/api/health` 验证。

部署地址：

https://zhiyue-tazg.onrender.com

健康检查地址：

https://zhiyue-tazg.onrender.com/api/health

管理后台地址（同域由 Express 托管，SPA 兜底）：

https://zhiyue-tazg.onrender.com/

### B.3 数据库迁移记录

云端数据库采用 TiDB Cloud Starter。

迁移采用仅导出数据的方式，避免覆盖已有云端结构。

迁移完成后核对六张业务表（迁移时）：

| 数据表 | 记录数 |
|---|---:|
| users | 4 |
| venues | 5 |
| time_slot_rules | 5 |
| reservations | 10 |
| check_ins | 1 |
| appeals | 2 |
| 合计 | 27 |

后续测试新增 1 条预约，复核时为 11 条（见 `docs/go-live-checklist.md` 初始化数据一节）。

五项外键孤立记录检查均为 0。

数据库连接启用了 TLS，并验证证书。

### B.4 云端运行验证

Render 最新部署提交：

0dbd7ba

部署状态：Deployed

健康检查返回 HTTP 200。

数据库连接检查结果：database = 1。

运行环境：production。

2026-12-19 线上复核结果：

| 检查项 | 结果 |
|---|---|
| `GET /api/health` | 200，`database=1`，`storageDriver=local`，`nodeEnv=production` |
| `GET /` | 200，返回管理后台页面（含 `id="app"`） |
| `GET /reservations` | 200，子路由刷新不 404 |
| `POST /api/auth/login`（ADMIN001） | 200，角色 `college_admin` |
| `GET /api/admin/overview` | 200，预约 11 条、场地 5 个、学生 2 人 |

截图见 `docs/screenshots/`：`render-live.png`、`render-deploy.png`、`cloud-health.png`、`tidb-active.png`、`tidb-data.png`、`github.png`、`api-config.png`、`miniprogram-home.png`。

### B.5 小程序配置

小程序 API 地址：

https://zhiyue-tazg.onrender.com

测试用户编号：1。

开发工具中已完成 API 地址修改，首页能够正常编译和显示。

体验版版本 `1.0.0` 已上传并设置为体验版，二维码有效期至 2026-12-27（截图：`docs/screenshots/trial-version-qr.png`）；request 合法域名已保存为 `https://zhiyue-tazg.onrender.com`。手机端体验版正常模式访问时仍会出现 `request:fail url not in domain list`；答辩演示时在体验版右上角【…】→【打开调试】，可临时跳过域名校验并访问线上接口。正式发布仍需配置已备案的 HTTPS 合法域名。

### B.6 部署限制与待完善事项

1. Render Free 服务可能休眠，首次访问可能出现冷启动延迟。
2. 当前文件存储驱动仍为 local，尚未完成云端对象存储验证。
3. 微信登录尚未正式接入，当前使用固定测试用户。
4. 小程序尚未完成微信体验版发布。
5. 尚未购买正式业务域名及配置正式发布所需的合法域名。
6. 定时爽约任务在 Render Free 休眠期间不能保证持续执行。

以上未完成事项不计入已完成的云端部署功能。

### B.7 部署结论

项目已完成 GitHub 代码托管、Render 后端部署、TiDB Cloud 数据迁移及后端数据库连接验证。

当前具备云端后端运行基础，但尚未达到完整正式上线条件。后续需继续完善对象存储、微信身份认证、业务规则执行及正式发布配置。
