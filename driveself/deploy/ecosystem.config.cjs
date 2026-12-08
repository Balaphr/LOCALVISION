module.exports = {
  apps: [
    {
      name: 'driveself',
      script: 'server/index.js',
      cwd: '/var/www/driveself',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_memory_restart: '1G',
      env: {
        NODE_ENV: 'production',
        HOST: '127.0.0.1',
        PORT: '3046',
        BASE_PATH: '/driveself',
        SUBPATH_ONLY: 'true',
        DATA_DIR: '/var/www/driveself/data',
        // Optional: set a 64-char hex key to manage the AES-256-GCM storage vault via env
        // DRIVESELF_VAULT_KEY: 'replace-with-64-hex-chars',
      },
    },
  ],
};
