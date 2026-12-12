// 认证相关工具：密码哈希 + 登录令牌
//
// 不引入 bcrypt / jsonwebtoken 依赖：
//   - 密码用 Node 内置 crypto.scrypt（加盐、慢哈希），存库格式 scrypt$salt$hash
//   - 令牌用 HMAC-SHA256 签名的自包含字符串，格式 base64url(payload).signature
// 这样部署时不需要额外系统依赖，也便于说明原理。

const crypto = require('crypto');

const SALT_BYTES = 16;
const KEY_LENGTH = 64;
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 小时

function getSecret() {
  return process.env.AUTH_SECRET || 'zhiyue-dev-secret-please-change-in-production';
}

function hashPassword(password) {
  const salt = crypto.randomBytes(SALT_BYTES);
  const hash = crypto.scryptSync(String(password), salt, KEY_LENGTH);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function verifyPassword(password, stored) {
  if (!stored || typeof stored !== 'string') return false;

  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;

  const salt = Buffer.from(parts[1], 'hex');
  const expected = Buffer.from(parts[2], 'hex');

  if (!salt.length || !expected.length) return false;

  const actual = crypto.scryptSync(String(password), salt, expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

function signToken(payload) {
  const body = { ...payload, exp: Date.now() + TOKEN_TTL_MS };
  const data = Buffer.from(JSON.stringify(body)).toString('base64url');
  const signature = crypto
    .createHmac('sha256', getSecret())
    .update(data)
    .digest('base64url');

  return `${data}.${signature}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;

  const parts = token.split('.');
  if (parts.length !== 2) return null;

  const [data, signature] = parts;
  const expected = crypto
    .createHmac('sha256', getSecret())
    .update(data)
    .digest('base64url');

  const a = Buffer.from(signature);
  const b = Buffer.from(expected);

  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  let payload;
  try {
    payload = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
  } catch (error) {
    return null;
  }

  if (!payload || !payload.exp || payload.exp < Date.now()) return null;

  return payload;
}

module.exports = {
  hashPassword,
  verifyPassword,
  signToken,
  verifyToken
};
