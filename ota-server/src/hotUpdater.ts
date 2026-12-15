import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import Database from 'better-sqlite3';
import { Kysely, SqliteDialect } from 'kysely';
import { createHotUpdater } from '@hot-updater/server';
import { kyselyAdapter } from '@hot-updater/server/adapters/kysely';
import { s3Storage } from '@hot-updater/aws';

process.loadEnvFile('.env.hotupdater');
const data = resolve(process.env.OTA_DATA_DIR || './data');
mkdirSync(data, { recursive: true, mode: 0o700 });
const sqlite = new Database(resolve(data, 'updates.sqlite'));
sqlite.pragma('journal_mode = WAL');
sqlite.pragma('busy_timeout = 5000');

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

export const hotUpdater = createHotUpdater({
  database: kyselyAdapter({ db: new Kysely({ dialect: new SqliteDialect({ database: sqlite }) }), provider: 'sqlite' }),
  clientAccess: 'public',
  storage: s3Storage({
    region: 'auto',
    endpoint: required('R2_ENDPOINT'),
    credentials: { accessKeyId: required('R2_ACCESS_KEY_ID'), secretAccessKey: required('R2_SECRET_ACCESS_KEY') },
    bucketName: required('R2_BUCKET_NAME'),
  }),
});
