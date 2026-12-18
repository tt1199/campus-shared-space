// 全局配置：后端地址与当前测试用户
// 单独放成一个模块（有 export 即为模块），避免各页面文件在顶层
// 重复声明同名 const 而触发 TS2451「Cannot redeclare block-scoped variable」。
export const API_BASE = 'https://zhiyue-tazg.onrender.com'

// 课程项目阶段还没做登录，先固定用 1 号测试用户
export const TEST_USER_ID = 1
