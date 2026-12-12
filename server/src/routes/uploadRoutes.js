// 图片上传接口
//
// POST /api/uploads
// body: { filename, contentType, dataBase64, scene }
//   scene 用于区分用途（venue_image / checkin_photo），仅做记录与日志，不参与存储
//
// 响应：
//   local 驱动：{ mode:'stored',    url, key }              文件已保存，url 可直接访问
//   s3   驱动：{ mode:'presigned',  url, key, uploadUrl }   客户端需 PUT 到 uploadUrl，再用 url 访问
//
// 设计要点：二进制永远不写进数据库，库里只存 URL。

const express = require('express');
const storage = require('../storage');

const router = express.Router();

const SCENES = ['venue_image', 'checkin_photo', 'other'];

router.get('/config', (req, res) => {
  res.json({
    code: 200,
    message: '上传配置获取成功',
    data: {
      driver: storage.driverName,
      maxBytes: storage.MAX_BYTES,
      allowedTypes: Object.keys(storage.ALLOWED_TYPES),
      scenes: SCENES
    }
  });
});

router.post('/', async (req, res) => {
  const body = req.body || {};
  const filename = String(body.filename || '');
  const contentType = String(body.contentType || '').toLowerCase();
  const dataBase64 = body.dataBase64;
  const scene = SCENES.includes(body.scene) ? body.scene : 'other';

  if (typeof dataBase64 !== 'string' || !dataBase64) {
    return res.status(400).json({
      code: 400,
      message: '缺少图片数据（dataBase64 必填）'
    });
  }

  if (!storage.ALLOWED_TYPES[contentType]) {
    return res.status(400).json({
      code: 400,
      message: `不支持的图片类型：${contentType || '(空)'}，仅支持 png / jpeg / webp`
    });
  }

  // base64 长度约等于 4/3 原始字节
  const size = Math.floor((dataBase64.length * 3) / 4);

  if (size > storage.MAX_BYTES) {
    return res.status(400).json({
      code: 400,
      message: `图片超过大小限制（${Math.round(storage.MAX_BYTES / 1024 / 1024)}MB）`
    });
  }

  try {
    const driver = storage.getDriver();
    const result = await driver.save(dataBase64, contentType, filename);

    console.log(`[upload] driver=${driver.name} scene=${scene} key=${result.key} size=${size}`);

    res.status(201).json({
      code: 201,
      message: '上传成功',
      data: {
        ...result,
        size,
        scene
      }
    });
  } catch (error) {
    const status = error.statusCode || 500;
    console.error('上传失败：', error.message);
    res.status(status).json({
      code: status,
      message: error.statusCode ? error.message : '上传失败，请稍后重试'
    });
  }
});

module.exports = router;
