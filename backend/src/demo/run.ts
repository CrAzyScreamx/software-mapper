/**
 * The real server with a fake GitHub and a fake Claude, to click through everything.
 *
 *   node src/demo/run.ts                  set up already
 *   node src/demo/run.ts --before-setup   starts with the setup code
 *   node src/demo/run.ts --built          serves frontend/dist itself, without Vite
 */
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';

// Its sign-in lets anyone be the owner.
if (process.env.NODE_ENV === 'production') {
  console.error('The demo has no real sign-in, so it does not run with NODE_ENV=production.');
  process.exit(1);
}
const { values } = parseArgs({
  options: {
    'before-setup': { type: 'boolean', default: false },
    built: { type: 'boolean', default: false },
  },
});
// Never the owner's own settings: a real database or key has no place here.
Object.assign(process.env, {
  DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgres://mapper:mapper@127.0.0.1:5455/mapper_test',
  PUBLIC_URL: values.built ? 'http://localhost:8787' : 'http://localhost:5173',
  ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
  PORT: '8787',
  // Copies of code go here, apart from those of a real server.
  DATA_DIR: fileURLToPath(new URL('../../data/demo', import.meta.url)),
});
// Only now, because these modules read the settings when they load.
const { startDemo } = await import('./start.ts');
await startDemo(values['before-setup']);
