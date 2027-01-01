import { env } from '../env.ts';
import type { FakeGitHub } from '../github/fake.ts';

/** What each push adds a function to. */
const CHANGED: Record<string, { path: string; code: (n: number) => string }> = {
  'ada/shop': {
    path: 'apps/api/src/auth/session.ts',
    code: (n) => `\nexport function pushedChange${n}() {\n  return ${n};\n}\n`,
  },
  'ada/booking': {
    path: 'src/booking/rooms/service.py',
    code: (n) => `\n\ndef pushed_change_${n}():\n    return ${n}\n`,
  },
};

const escape = (text: string): string =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');

const html = (title: string, body: string): string =>
  `<!doctype html><meta charset="utf-8"><title>${title}</title>
<style>body{font:16px system-ui;max-width:40rem;margin:4rem auto;padding:0 1rem}a,button{display:inline-block;margin:.5rem 1rem .5rem 0;padding:.5rem 1rem;border:1px solid #444;border-radius:6px;background:#fff;color:#111;font:inherit;text-decoration:none;cursor:pointer}</style>
<p><strong>Fake GitHub</strong> for the Software Mapper demo</p><h1>${title}</h1>${body}`;

const link = (address: string, query: Record<string, string>, text: string): string =>
  `<a href="${escape(`${address}?${new URLSearchParams(query).toString()}`)}">${escape(text)}</a>`;

/** The pages of GitHub a person sees on the way, and one to push a change. */
export function makePages(github: () => FakeGitHub, port: number) {
  let pushes = 0;

  async function push(name: string): Promise<string> {
    const change = CHANGED[name];
    if (change === undefined) return html('Unknown repository', '');
    const fake = github();
    fake.commit(change.path, fake.read(change.path, name) + change.code(++pushes), name);
    const { body, headers } = fake.pushOf(name);
    const sent = await fetch(`http://127.0.0.1:${port}/api/github/webhook`, {
      method: 'POST',
      body,
      headers,
    });
    return html(
      sent.ok ? 'Pushed' : `The webhook answered ${sent.status}`,
      `<p>${change.path} in ${name} has a new function. If ${name} is mapped, its map updates now.</p><a href="/">Back</a>`,
    );
  }

  return (path: string, query: URLSearchParams, body: string): string | Promise<string> | undefined => {
    if (path === '/') {
      const buttons = github().names.map(
        (name) => `<button name="repository" value="${name}">Push a change to ${name}</button>`,
      );
      return html('Repositories', `<form method="post" action="/push">${buttons.join('')}</form>`);
    }
    if (path === '/push') return push(new URLSearchParams(body).get('repository') ?? '');
    if (path === '/settings/apps/new') {
      const manifest = JSON.parse(new URLSearchParams(body).get('manifest') ?? '{}') as {
        redirect_url?: string;
      };
      const back = { code: 'good', state: query.get('state') ?? '' };
      // Until the app is installed, it may read nothing.
      github().installed = false;
      return html('Create the app', link(manifest.redirect_url ?? '', back, 'Create GitHub App as ada'));
    }
    if (path.endsWith('/installations/new')) {
      github().installed = true;
      return html(
        'Install the app',
        `<p>The app may now read ${github().names.join(' and ')}.</p>${link(`${env.PUBLIC_URL}/api/auth/login`, {}, 'Install and go back')}`,
      );
    }
    if (path === '/login/oauth/authorize') {
      const back = query.get('redirect_uri') ?? '';
      const state = query.get('state') ?? '';
      return html(
        'Sign in',
        link(back, { code: 'good', state }, 'Sign in as ada (the owner)') +
          link(back, { code: 'stranger', state }, 'Sign in as mallory (refused)'),
      );
    }
    return undefined;
  };
}
