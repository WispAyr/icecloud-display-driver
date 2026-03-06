module.exports = {
  apps: [
    {
      name: 'icecloud-display',
      script: 'dist/server.js',
      cwd: '/Users/noc/operations/icecloud-display-driver',
      env: {
        NODE_ENV: 'production',
      },
      watch: false,
      max_memory_restart: '150M',
      restart_delay: 5000,
    },
  ],
};
