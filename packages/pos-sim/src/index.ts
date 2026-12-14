import { DEFAULT_CONFIG } from './config.ts';
import { buildServer } from './server.ts';

const port = Number(process.env.PORT ?? 4000);
// 0.0.0.0 so a simulator, emulator, or phone on the same network can reach the server.
const host = process.env.HOST ?? '0.0.0.0';

const { app } = buildServer(DEFAULT_CONFIG);

try {
  await app.listen({ port, host });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
