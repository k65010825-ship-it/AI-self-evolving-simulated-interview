import { createApiApp } from './app.ts';
import { createDatabase } from '../../../packages/db/src/client.ts';
import { ManagementRepository } from '../../../packages/db/src/repositories/management.ts';
import { ManagementService } from './management/service.ts';
const port = Number(process.env.API_PORT ?? 3100);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid API_PORT');
const handle = process.env.DATABASE_URL ? createDatabase() : null;
const app = handle
  ? createApiApp('api', {
      management: new ManagementService(new ManagementRepository(handle.db)),
      ...(process.env.INTERNAL_SERVICE_TOKEN ? { internalToken: process.env.INTERNAL_SERVICE_TOKEN } : {}),
    })
  : createApiApp();
const server = Bun.serve({ hostname: process.env.API_HOST ?? '127.0.0.1', port, fetch: app.fetch });
console.log(`API ${handle ? 'management' : 'scaffold'}: http://127.0.0.1:${port}/health`);
if (handle) {
  const close = async () => {
    server.stop();
    await handle.close();
    process.exit(0);
  };
  process.once('SIGINT', () => void close());
  process.once('SIGTERM', () => void close());
}
