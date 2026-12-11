// 时间格式化工具
//
// 背景：mysql2 默认把 MySQL 的 DATETIME 转成 JS 的 Date 对象，
// 而 Express 用 JSON.stringify 输出响应时，Date 会被序列化成 UTC 的 ISO
// 字符串（形如 "2026-12-12T06:00:00.000Z"）。小程序端再去掉 Z 当本地时间
// 解析，就会整体偏移 8 小时。
//
// 解决办法有两个：
//   1) SQL 里用 DATE_FORMAT(...) 直接返回字符串（查询场景，推荐，零转换）
//   2) 需要返回 Date 对象时，用本文件的 toDateTimeString 转成本地时间字符串
// 两者都不让 Date 对象穿过 HTTP 边界。

const pad = (n) => String(n).padStart(2, '0');

// Date -> "YYYY-MM-DD HH:mm:ss"（本地时间）
function toDateTimeString(value) {
  if (!value) {
    return null;
  }

  const date = value instanceof Date ? value : new Date(value);

  if (Number.isNaN(date.getTime())) {
    return null;
  }

  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

module.exports = {
  toDateTimeString
};
