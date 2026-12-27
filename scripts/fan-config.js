'use strict';
// Where to find the fan. Order of precedence:
//   1. environment variables FAN_HOST and FAN_PORT
//   2. scripts/config.json  ({ "host": "...", "port": 8899 })  -- not committed
const fs = require('fs');
const path = require('path');

function load() {
  let cfg = {};
  try {
    cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
  } catch (e) { /* no file: fall through to env vars */ }
  const host = process.env.FAN_HOST || cfg.host;
  const port = parseInt(process.env.FAN_PORT || cfg.port || '8899', 10);
  if (!host || host === 'FAN_IP_ADDRESS') {
    process.stderr.write('Set FAN_HOST or create scripts/config.json (see config.example.json)\n');
    process.exit(2);
  }
  return { host, port };
}

module.exports = load();
