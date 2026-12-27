'use strict';
const { loadConfig } = require('./src/config');
const { createDb } = require('./src/db');
const { createApp } = require('./src/app');

async function main() {
  const config = loadConfig();
  const db = createDb({ config });
  await db.init({ seedDemo: config.seedDemo });
  const app = createApp({ db, config });
  app.listen(config.port, () => {
    console.log(`BizAssist AI listening on port ${config.port} (database: ${db.type}, demo: ${config.seedDemo ? 'on' : 'off'})`);
  });
}
main().catch((err) => { console.error('Failed to start:', err); process.exit(1); });
