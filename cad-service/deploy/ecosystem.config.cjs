/*
 * PM2: wizualizator na serwerze („mavinci-cad”) — usługa HTTP dla CRM, tylko 127.0.0.1:8765.
 * Token MAVINCI_CAD_TOKEN jest czytany z .env CRM (jeden sekret dla obu usług; domyślnie ../frontend/.env obok cad-service,
 * inna ścieżka: MAVINCI_FRONTEND_ENV). Uruchamia `deploy/install.sh` przy `yarn deploy`.
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const FRONTEND_ENV = process.env.MAVINCI_FRONTEND_ENV || path.resolve(ROOT, '..', 'frontend', '.env');

function envValue(file, key) {
  try {
    const line = fs.readFileSync(file, 'utf8').split(/\r?\n/).find((row) => row.trim().startsWith(`${key}=`));
    return line ? line.slice(line.indexOf('=') + 1).trim().replace(/^(['"])(.*)\1$/, '$2') : '';
  } catch {
    return '';
  }
}

module.exports = {
  apps: [
    {
      name: 'mavinci-cad',
      cwd: ROOT,
      script: path.join(ROOT, '.venv', 'bin', 'python'),
      args: '-m mavinci_cad serwer --host 127.0.0.1 --port 8765',
      interpreter: 'none',
      env: {
        MAVINCI_CAD_TOKEN: envValue(FRONTEND_ENV, 'MAVINCI_CAD_TOKEN'),
        PYTHONUNBUFFERED: '1',
        MPLBACKEND: 'Agg',
      },
      autorestart: true,
      max_restarts: 20,
      restart_delay: 3000,
      max_memory_restart: '1500M',
    },
  ],
};
