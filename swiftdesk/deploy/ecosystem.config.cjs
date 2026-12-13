module.exports = {
  apps: [
    {
      name: 'swiftdesk-balasoftware',
      script: './server/index.js',
      cwd: '/opt/swiftdesk',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      max_memory_restart: '512M',
      env: {
        NODE_ENV: 'production',
        HOST: '127.0.0.1',
        PORT: 3045,
        BASE_PATH: '/swiftdesk',
        SUBPATH_ONLY: 'true',
      },
    },
  ],
};
