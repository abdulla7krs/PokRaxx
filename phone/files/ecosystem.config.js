// PokRaxx: how PM2 starts the dashboard on this phone
const fs = require('fs');
module.exports = { apps: [{ name: 'dashboard', script: '/usr/local/lib/node_modules/ezpm2gui/dist/server/index.js', cwd: '/root/.ezpm2gui', max_memory_restart: '400M', restart_delay: 5000,
  env: { NODE_ENV: 'production', PORT: '3101', HOST: '127.0.0.1', LANG: 'C.UTF-8', EZPM2GUI_CONFIG_DIR: '/root/.ezpm2gui/config', EZPM2GUI_SECRET: fs.readFileSync('/root/.ezpm2gui/secret', 'utf8').trim(), EZTERM_USER: '@USER@', EZ_GUEST_PORTAL: '0', EZ_OWNER_DOOR: '0', EZ_KEY_DOOR: '1' } }] };
