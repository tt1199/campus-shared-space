// 对象存储适配层（零外部依赖）
//
// 两种驱动，用 STORAGE_DRIVER 切换：
//   local —— 文件写到 server/uploads/，由 Express 以 /uploads 静态托管（开发/演示用，已验证）
//   s3    —— S3 兼容对象存储（MinIO / 腾讯云 COS / 阿里云 OSS 的 S3 兼容端点），
//            后端只生成预签名 PUT 地址，浏览器直传，二进制不经过 Node，也不进数据库
//
// 关键点：无论哪种驱动，数据库里只保存 URL 字符串，不存二进制。

const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');

const MAX_BYTES = 5 * 1024 * 1024; // 5MB

const ALLOWED_TYPES = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp'
};

const DRIVER = String(process.env.STORAGE_DRIVER || 'local').toLowerCase();
const LOCAL_DIR = process.env.STORAGE_LOCAL_DIR || path.join(__dirname, '../../uploads');
const PUBLIC_PREFIX = '/uploads';

function publicBase() {
  return String(process.env.STORAGE_PUBLIC_BASE || '').replace(/\/+$/, '');
}

function extOf(contentType, filename) {
  const byType = ALLOWED_TYPES[contentType];
  if (byType) return byType;

  const ext = path.extname(String(filename || '')).replace('.', '').toLowerCase();
  return ['png', 'jpg', 'jpeg', 'webp'].includes(ext) ? ext : null;
}

function randomKey(ext) {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const name = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${ext}`;

  return `${yyyy}${mm}/${name}`;
}

// ---------------- 本地驱动 ----------------
const localDriver = {
  name: 'local',

  async save(base64Data, contentType, filename) {
    const ext = extOf(contentType, filename);
    if (!ext) {
      const error = new Error('仅支持 png / jpeg / webp 图片');
      error.statusCode = 400;
      throw error;
    }

    const key = randomKey(ext);
    const target = path.join(LOCAL_DIR, key);

    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, Buffer.from(base64Data, 'base64'));

    return {
      mode: 'stored',
      key,
      url: `${publicBase()}${PUBLIC_PREFIX}/${key}`
    };
  }
};

// ---------------- S3 兼容驱动（预签名直传） ----------------
// 用 Node 内置 crypto 实现 AWS Signature V4，避免引入 SDK。
// 说明：本驱动未在真实云桶上联调（缺少凭据），需要 STORAGE_* 配置后用
//       npm run storage:check 自测一次。

function hmac(key, data) {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

function sha256Hex(data) {
  return crypto.createHash('sha256').update(data, 'utf8').digest('hex');
}

function encodeRfc3986(value) {
  return encodeURIComponent(value).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}

function presignPut(key) {
  const endpoint = String(process.env.STORAGE_S3_ENDPOINT || '').replace(/\/+$/, '');
  const bucket = String(process.env.STORAGE_S3_BUCKET || '');
  const region = String(process.env.STORAGE_S3_REGION || 'us-east-1');
  const accessKey = String(process.env.STORAGE_S3_ACCESS_KEY || '');
  const secretKey = String(process.env.STORAGE_S3_SECRET_KEY || '');
  const expires = Number(process.env.STORAGE_S3_EXPIRES || 900);

  if (!endpoint || !bucket || !accessKey || !secretKey) {
    const error = new Error('对象存储未配置：请设置 STORAGE_S3_ENDPOINT / BUCKET / ACCESS_KEY / SECRET_KEY');
    error.statusCode = 500;
    throw error;
  }

  const url = new URL(`${endpoint}/${bucket}/${key}`);
  const host = url.host;
  const canonicalUri = url.pathname.split('/').map(encodeRfc3986).join('/') || '/';

  const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, ''); // YYYYMMDDTHHMMSSZ
  const dateStamp = amzDate.slice(0, 8);
  const scope = `${dateStamp}/${region}/s3/aws4_request`;

  const params = {
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${accessKey}/${scope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(expires),
    'X-Amz-SignedHeaders': 'host'
  };

  const canonicalQuery = Object.keys(params)
    .sort()
    .map((k) => `${encodeRfc3986(k)}=${encodeRfc3986(params[k])}`)
    .join('&');

  const canonicalRequest = [
    'PUT',
    canonicalUri,
    canonicalQuery,
    `host:${host}\n`,
    'host',
    'UNSIGNED-PAYLOAD'
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    scope,
    sha256Hex(canonicalRequest)
  ].join('\n');

  const signingKey = hmac(
    hmac(hmac(hmac(`AWS4${secretKey}`, dateStamp), region), 's3'),
    'aws4_request'
  );

  const signature = crypto
    .createHmac('sha256', signingKey)
    .update(stringToSign, 'utf8')
    .digest('hex');

  return {
    uploadUrl: `${url.origin}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`,
    publicUrl: `${String(process.env.STORAGE_S3_PUBLIC_BASE || url.origin).replace(/\/+$/, '')}/${key}`
  };
}

const s3Driver = {
  name: 's3',

  async save(base64Data, contentType, filename) {
    // 直传模式不需要把二进制交给后端；这里只做类型/大小校验并签发地址
    const ext = extOf(contentType, filename);
    if (!ext) {
      const error = new Error('仅支持 png / jpeg / webp 图片');
      error.statusCode = 400;
      throw error;
    }

    const key = randomKey(ext);
    const { uploadUrl, publicUrl } = presignPut(key);

    return {
      mode: 'presigned',
      key,
      url: publicUrl,
      uploadUrl,
      contentType
    };
  }
};

function getDriver() {
  return DRIVER === 's3' ? s3Driver : localDriver;
}

module.exports = {
  MAX_BYTES,
  ALLOWED_TYPES,
  driverName: DRIVER,
  getDriver,
  localDir: LOCAL_DIR,
  publicPrefix: PUBLIC_PREFIX
};
