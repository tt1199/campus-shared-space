#!/usr/bin/env bash
# 智约 · 一键部署脚本（在云服务器上执行，Ubuntu/Debian 验证）
#
# 用法：
#   sudo bash deploy/deploy.sh
#
# 前置：仓库已克隆到 /opt/zhiyue，且 server/.env 已按 .env.example 填好。
# 幂等：重复执行只会重新安装依赖、跑迁移、重载服务。

set -euo pipefail

APP_DIR="/opt/zhiyue"
SERVER_DIR="${APP_DIR}/server"
ADMIN_DIST="${APP_DIR}/admin"
WEB_ROOT="/var/www/zhiyue-admin"
SERVICE="zhiyue-api"

log() { echo -e "\n\033[1;34m==> $*\033[0m"; }

log "检查运行环境"
node -v
npm -v
mysql --version

log "安装后端依赖（使用 package-lock，保证可复现）"
cd "${SERVER_DIR}"
npm ci --omit=dev

log "校验 .env"
if [ ! -f "${SERVER_DIR}/.env" ]; then
  echo "缺少 ${SERVER_DIR}/.env，请先 cp .env.example .env 并填写" >&2
  exit 1
fi

log "执行数据库迁移"
npm run migrate

log "导入演示数据（已存在则跳过）"
npm run seed

log "准备管理后台静态目录"
sudo mkdir -p "${WEB_ROOT}"
sudo rsync -a --delete "${ADMIN_DIST}/" "${WEB_ROOT}/"
sudo chown -R www-data:www-data "${WEB_ROOT}"

log "配置 Nginx"
sudo cp "${APP_DIR}/deploy/nginx.conf" /etc/nginx/sites-available/zhiyue.conf
sudo ln -sf /etc/nginx/sites-available/zhiyue.conf /etc/nginx/sites-enabled/zhiyue.conf
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t
sudo systemctl reload nginx

log "启动/重载后端服务"
if systemctl list-unit-files | grep -q "^${SERVICE}.service"; then
  sudo systemctl restart "${SERVICE}"
else
  sudo cp "${APP_DIR}/deploy/zhiyue-api.service" /etc/systemd/system/${SERVICE}.service
  sudo systemctl daemon-reload
  sudo systemctl enable --now "${SERVICE}"
fi

log "健康检查"
sleep 2
curl -fsS http://127.0.0.1:3000/api/health | head -c 400
echo
curl -fsS -o /dev/null -w "管理后台 HTTP 码：%{http_code}\n" http://127.0.0.1/
curl -fsS -o /dev/null -w "子路由刷新 HTTP 码：%{http_code}\n" http://127.0.0.1/reservations

log "部署完成"
echo "管理后台： http://<服务器公网IP>/"
echo "接口健康： http://<服务器公网IP>/api/health"
