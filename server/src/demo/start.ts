import { fileURLToPath } from 'node:url';
import { fakeClaude } from '../claude/fake.ts';
import { connectOwnSchema } from '../db/own-schema.ts';
import { env } from '../env.ts';
import { writeSample } from '../facts/samples/write.ts';
import { connectFakeApp, createFakeGitHub, type FakeGitHub } from '../github/fake.ts';
import { runBuild } from '../maps/build.ts';
import { startServer, stopOnSignal } from '../server.ts';
import { saveClaudeAccess } from '../settings/service.ts';
import type { Runs } from '../worker.ts';
import { DEMO_CLAUDE } from './claude.ts';
import { makePages } from './pages.ts';

const GITHUB_PORT = 8788;
/** Per answer. Slow enough to watch a build and to stop it. */
const DELAY_MS = 4000;
const API_KEY = 'sk-ant-api03-demo-key-that-is-not-real';

export async function startDemo(beforeSetup: boolean): Promise<void> {
  // The folder for copies is settled by now. The search model is shared, because it is a large download.
  env.DATA_DIR = fileURLToPath(new URL('../../data', import.meta.url));
  const folders = { 'ada/shop': await writeSample('shop'), 'ada/booking': await writeSample('booking') };
  // First, because its fixed port keeps a second demo from emptying the tables of this one.
  const github: FakeGitHub = await createFakeGitHub(
    folders,
    GITHUB_PORT,
    makePages(() => github, env.PORT),
  );
  const { db, drop } = await connectOwnSchema(env.DATABASE_URL, 'demo');
  if (!beforeSetup) {
    await connectFakeApp(db);
    await saveClaudeAccess(db, 'apiKey', API_KEY);
  }
  const { command } = await fakeClaude(DEMO_CLAUDE);
  const claude = { ...command, env: { ...command.env, DEMO_DELAY: String(DELAY_MS) } };
  const run: Runs['build'] = (input) => runBuild({ ...input, claude });
  // Only this computer may reach it: anyone can sign in as the owner.
  const server = await startServer(db, { build: run, update: run }, env.PORT, '127.0.0.1');

  console.log(`
The demo runs. Everything in it is made up, and it starts empty each time.

  Open              ${env.PUBLIC_URL}
  ${beforeSetup ? 'Setup             enter the setup code printed above, then create and install the app' : 'Already set up    only sign-in is left'}
  Sign in           choose ada on the fake GitHub; mallory is refused
  Push a change     ${github.url}  (the map of that repository updates by itself)
  Claude key        any that starts with sk-ant-api, or sk-ant-oat for a subscription.
                    One with "wrong" in it is refused at the next build.
  Agents            create a token on Settings and use the address http://localhost:${env.PORT}/mcp/shop
  A build           takes about 20 seconds, so there is time to stop it
  Stop the demo     Ctrl+C
`);
  stopOnSignal(async () => {
    await server.stop();
    await github.close();
    await drop();
  });
}
