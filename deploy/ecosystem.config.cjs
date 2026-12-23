// PM2: pm2 start deploy/ecosystem.config.cjs && pm2 save
module.exports = {
  apps: [
    {
      name: 'scoreboard',
      cwd: '/opt/scoreboard/server',
      script: 'src/index.js',
      instances: 1, // one process: timers and viewer counts live in memory
      exec_mode: 'fork',
      node_args: '--env-file=/opt/scoreboard/.env',
      max_memory_restart: '400M',
      kill_timeout: 5000,
      time: true,
    },
  ],
};
