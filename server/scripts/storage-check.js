// 对象存储自检
//
// 运行：npm run storage:check
//
// local 驱动：把一个 1x1 PNG 写进 uploads/，校验文件存在并打印可访问 URL
// s3    驱动：生成预签名地址后真实 PUT 一次，再 GET 校验可访问（需要 STORAGE_S3_* 配置）

require('dotenv').config();
const fs = require('fs/promises');
const path = require('path');
const storage = require('../src/storage');

// 1x1 透明 PNG
const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

async function main() {
  const driver = storage.getDriver();
  console.log(`存储驱动：${driver.name}`);

  const result = await driver.save(PNG_BASE64, 'image/png', 'selftest.png');
  console.log('保存结果：', JSON.stringify(result, null, 2));

  if (result.mode === 'stored') {
    const file = path.join(storage.localDir, result.key);
    const stat = await fs.stat(file);
    console.log(`[ok]   本地文件已写入：${file}（${stat.size} 字节）`);
    console.log(`[ok]   访问路径：http://127.0.0.1:${process.env.PORT || 3000}${result.url}`);
    return;
  }

  // 预签名直传：真实 PUT 到对象存储
  const putRes = await fetch(result.uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': 'image/png' },
    body: Buffer.from(PNG_BASE64, 'base64')
  });

  console.log(`PUT 状态：${putRes.status}`);

  if (!putRes.ok) {
    console.error('[fail] 预签名上传失败，请检查 AK/SK、桶名、区域与 CORS');
    process.exitCode = 1;
    return;
  }

  const getRes = await fetch(result.url);
  console.log(`GET 状态：${getRes.status}`);
  console.log(getRes.ok ? '[ok]   对象可访问' : '[fail] 对象不可访问，请检查桶的读权限');
  process.exitCode = getRes.ok ? 0 : 1;
}

main().catch((error) => {
  console.error('[fail]', error.message);
  process.exitCode = 1;
});
