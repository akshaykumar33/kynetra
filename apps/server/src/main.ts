import { buildApp } from './app';
import { loadConfig } from './config';
import { openDatabase } from './db/client';
import { seedNorthgate } from './db/seed';
import { openPostgresBus } from './realtime/bus';

const config = loadConfig();
const database = openDatabase(config.DATABASE_URL);
// on Vercel the build migrates once per deployment, so instances don't race each other at start
if (!process.env.VERCEL) await database.migrate();
if (config.SEED_ON_START) await seedNorthgate(database.db);

const bus = config.DATABASE_URL_UNPOOLED
  ? openPostgresBus(config.DATABASE_URL_UNPOOLED, err => console.error('floor relay between instances failed', err))
  : undefined;
const app = await buildApp({ db: database.db, config, bus });

const shutdown = async () => {
  await app.close();
  await database.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

// not awaited: Vercel takes over the listening socket, so there the promise never settles
app.listen({ port: config.PORT, host: '0.0.0.0' }).catch(err => {
  app.log.error({ err }, 'could not start');
  process.exit(1);
});
