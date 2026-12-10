import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildApp } from './app.ts';
import { narratorFromEnv } from './narrator/config.ts';
import { AdventureStore, openDatabase } from './store.ts';

const envFile = fileURLToPath(new URL('../../../.env', import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);
const narrator = narratorFromEnv(process.env);

const port = Number(process.env.PORT ?? 3000);
const databasePath =
  process.env.DATABASE_PATH ?? fileURLToPath(new URL('../../../data/adventures.sqlite', import.meta.url));
const store = new AdventureStore(openDatabase(databasePath));
const app = buildApp({ narrator, store, logger: true });
await app.listen({ port, host: '127.0.0.1' });
