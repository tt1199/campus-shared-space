// PM2 进程配置
//
// 用法（服务器上，项目根目录或 server/ 目录）：
//   npm i -g pm2
//   pm2 start deploy/ecosystem.config.js --env production
//   pm2 save && pm2 startup
//
// 说明：环境变量优先从 server/.env 读取（dotenv），这里的 env 只覆盖运行环境差异。

module.exports = {
  apps: [
    {
      name: 'zhiyue-api',
      cwd: './server',
      script: 'src/app.js',
      instance: 1,              // 单实例：爽约扫描任务靠 setInterval，多实例会重复扫描
      exec_mode: 'fork',
      autorestart: true,
      max_memory_restart: '300M',
      watch: false,
      time: true,               // 日志带时间戳
      merge_logs: true,
      error_file: './logs/pm2-error.log',
      out_file: './logs/pm2-out.log',
      env: {
        NODE_ENV: 'development',
        PORT: 3000
      },
      env_production: {
        NODE_ENV: 'production',
        PORT: 3000
      }
    }
  ]
};
