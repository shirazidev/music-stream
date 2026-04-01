module.exports = {
  apps: [
    {
      name: 'music-stream',
      script: 'dist/main.js', // Typical NestJS compiled entry point
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '1G',
      
      // Restarts the application exactly every 1 hour
      cron_restart: '0 * * * *', 
      
      env: {
        NODE_ENV: 'production',
        PORT: 3007
      }
    }
  ]
};