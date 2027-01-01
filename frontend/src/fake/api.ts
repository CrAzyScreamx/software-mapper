import type {
  Build,
  CodeMap,
  ComponentDetail,
  Explanation,
  FileDetail,
  Lookup,
  Repository,
  Settings,
  Snippet,
} from 'shared/api';
import market from './market.json' with { type: 'json' };
import { sure } from '../lib/sure.ts';

/** An in-memory server for development and tests. Never part of the real app. */
export type Reply = { status: number; body?: unknown };
type Part = (typeof market.components)[number];
type Store = {
  repository: Repository;
  map: CodeMap;
  parts: Part[];
  explanations: Map<string, Explanation>;
  lookups: Lookup[];
  build: Build;
};

const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();
const ok = (body: unknown): Reply => ({ status: 200, body });
const fail = (status: number, error: string): Reply => ({ status, body: { error } });

const marketSystems = [
  ['Storefront', 'What customers see: browsing, the basket and paying.'],
  ['API', 'Signs people in, places orders and takes payments.'],
  ['Worker', 'Sends invoices and emails in the background.'],
  ['Shared data', 'The database that every Python service uses.'],
] as const;

/** Names and sizes from the layout proof on a large repository. */
const largeSystems: Record<string, string> = {
  'Web app':
    'Views 559449,Components and styles 227405,Utilities and types 74514,State and data 8373,App shell 6959,Onboarding docs 42354,Developer tooling 9973',
  'API and data':
    'API 96394,Web serving 18000,Core models 40289,Database and migrations 26616,Search and queries 54862,Time series 7136',
  'Issue pipeline':
    'Ingestion 8529,Event processing 9578,Event storage 177,Grouping 14055,Issue management 35389,Detection 17790,Workflows and incidents 36005',
  'Product telemetry':
    'Performance 17407,Replays and feedback 20624,Monitoring 24076,Releases and builds 37132,Dashboards and exploration 20184',
  'Integrations and messaging':
    'Integrations 93322,Apps and plugins 15181,Source control 8813,Setup pipelines 653,Notifications 24764',
  'Identity and accounts':
    'Authentication 13492,Users and organizations 15730,Security and audit 4651,Quotas and billing 3017,Onboarding and adoption 1804',
  'AI features': 'Seer 65019,AI monitoring 3735,Agents and assistants 1613,Investigations 8010',
  'Platform infrastructure':
    'Background tasks 25310,Services and silos 17625,Config and flags 16479,Shared utilities 30205,Storage and sampling 5967,Data lifecycle 17693,Operations and testing 27864,Event receivers 3852',
};

function largeParts(): { parts: Part[]; systems: { name: string; explanation: string }[] } {
  const systems = Object.keys(largeSystems).map((name) => ({
    name,
    explanation: `Everything about ${name.toLowerCase()}, from the public entry points to the records behind them.`,
  }));
  const flat = Object.values(largeSystems).flatMap((list, system) =>
    list.split(',').map((text) => ({
      system,
      name: text.replace(/ \d+$/, ''),
      lines: Number(sure(text.match(/\d+$/))[0]),
    })),
  );
  const id = (name: string) => name.toLowerCase().replaceAll(' ', '-');
  const parts = flat.map(({ system, name, lines }, i) => ({
    id: id(name),
    name,
    system,
    lines,
    folder: `src/${id(name)}/`,
    keywords: name.toLowerCase(),
    text: `Handles ${name.toLowerCase()}.\n\nText from a repository is never trusted: <img src=x onerror="document.title='broken'"> stays text.`,
    uses: [
      ...new Set(
        [1, 5, 11, 17, 26]
          .filter((n) => (i * n) % 7 < 4)
          .map((n) => id(sure(flat[(i * 3 + n) % flat.length]).name)),
      ),
    ].filter((other) => other !== id(name)),
    files: Array.from({ length: 4 + ((i * 13) % 60) }, (_, n) => ({
      name: n % 9 === 8 ? `part${n}/index.ts` : `${id(name)}-${n}.ts`,
      lines: 40 + ((n * 97) % 900),
      text: n ? 'Supports the main file.' : 'The main file of this component.',
      keywords: '',
      at: 7 * n + 1,
      code: `export const part = ${n};\nconst html = "<script>alert('never runs')</script>";`,
    })),
  }));
  return { parts, systems };
}

function buildOf(map: CodeMap, state: Build['state'], percent: number): Build {
  const done = Math.floor((percent / 100) * map.components.length + 0.001);
  const components = map.components.map((component, i) => ({
    ...component,
    state:
      i < done
        ? ('done' as const)
        : i === done && state === 'explaining'
          ? ('explaining' as const)
          : ('waiting' as const),
  }));
  const { systems, links } = map;
  return {
    state,
    percent,
    spent: 1.9 * (percent / 100),
    limit: 4,
    minutesLeft: (100 - percent) / 10,
    weeklyUse: null,
    misreadFiles: 0,
    leftOutFiles: 0,
    waitingFor: null,
    continueAdds: state === 'limit' ? 4 : 0,
    error: null,
    map: { systems, components, links },
  };
}

const unchanged = { codeChanged: false, suggestion: null, version: 'v1' };
const short = ({ id, name }: Part) => ({ id, name });

function makeStore(
  repository: Repository,
  parts: Part[],
  systems: { name: string; explanation: string }[],
  withLookups: boolean,
): Store {
  const map: CodeMap = {
    repository,
    systems: systems.map((system, i) => ({ ...system, id: `s${i}` })),
    components: parts.map(({ id, name, system, lines }) => ({
      id,
      name,
      lines,
      systemId: `s${system}`,
      state: 'done',
    })),
    links: parts.flatMap((part, i) =>
      part.uses.map((to, n) => ({ from: part.id, to, weight: 1 + ((i * 7 + n * 3) % 20) })),
    ),
    files: parts.flatMap((part) =>
      part.files.map((file) => ({
        id: `${part.id}/${file.name}`,
        componentId: part.id,
        path: part.folder + file.name,
        lines: file.lines,
      })),
    ),
  };
  const lookups = !withLookups
    ? []
    : market.questions.map(({ question, component, file, found }, i): Lookup => {
        const part = sure(parts.find(({ id }) => id === component));
        return {
          id: String(i),
          question,
          askedAt: minutesAgo([2, 9, 14, 22, 31, 60, 120, 180][i] ?? 200),
          answer: found
            ? {
                componentId: part.id,
                name: part.name,
                explanation: file ? sure(part.files[file]).text : sure(part.text.split('\n')[0]),
                uses: part.uses.map((id) => short(sure(parts.find((other) => other.id === id)))),
                usedBy: parts.filter((other) => other.uses.includes(part.id)).map(short),
                snippets: [snippetOf(part, file)],
              }
            : null,
          closest: found ? null : { componentId: part.id, name: part.name },
        };
      });
  const explanations = new Map<string, Explanation>(
    parts.map((part) => [part.id, { ...unchanged, text: part.text, writtenBy: 'claude' }]),
  );
  return { repository, map, parts, explanations, lookups, build: buildOf(map, 'done', 100) };
}

function snippetOf(part: Part, index: number): Snippet {
  const file = sure(part.files[index]);
  return {
    fileId: `${part.id}/${file.name}`,
    path: part.folder + file.name,
    startLine: file.at,
    code: file.code,
  };
}

const filesOf = (part: Part): FileDetail[] =>
  part.files.map((file, i) => ({
    id: `${part.id}/${file.name}`,
    path: part.folder + file.name,
    lines: file.lines,
    explanation: i ? file.text : 'The main file of this component.',
    snippet: snippetOf(part, i),
  }));

function detailOf({ map, parts, explanations }: Store, id: string): ComponentDetail | null {
  const part = parts.find((candidate) => candidate.id === id);
  if (!part) return null;
  const outside: Record<string, string[]> = { payments: ['Stripe'], emails: ['Postmark'] };
  return {
    id,
    name: part.name,
    system: { id: `s${part.system}`, name: sure(map.systems[part.system]).name },
    lines: part.lines,
    explanation: sure(explanations.get(id)),
    uses: part.uses.map((other) => short(sure(parts.find((candidate) => candidate.id === other)))),
    usedBy: parts.filter((other) => other.uses.includes(id)).map(short),
    outside: outside[id] ?? [],
    fileCount: part.files.length,
    files: filesOf(part).slice(0, 20),
  };
}

export type Scenario =
  | 'normal'
  | 'setup'
  | 'signedOut'
  | 'empty'
  | 'broken'
  | 'edited'
  | 'stopped'
  | 'limit'
  | 'reading'
  | 'subscription'
  | 'disconnected';

export function createFakeApi(scenario: Scenario = 'normal') {
  let session = scenario === 'setup' || scenario === 'signedOut' ? scenario : 'signedIn';
  const systems = marketSystems.map(([name, explanation]) => ({ name, explanation }));
  const large = largeParts();
  const repository = (
    id: string,
    status: Repository['status'],
    mappedAt: string | null,
    error: string | null = null,
  ): Repository => ({ id, name: id, status, mappedAt, error, hasAgentToken: id === 'pricing' });
  let stores =
    scenario === 'empty'
      ? []
      : [
          makeStore(repository('market', 'ready', minutesAgo(12)), market.components, systems, true),
          makeStore(repository('docs-site', 'building', null), market.components, systems, false),
          makeStore(repository('pricing', 'stale', minutesAgo(3000)), large.parts, large.systems, false),
          makeStore(repository('legacy-import', 'failed', null), market.components, systems, false),
        ];
  const available = ['storefront 22400 1.9', 'mobile-api 8100 0.7', 'warehouse 61300 5.2'].map((text, i) => {
    const [name, lines, cost] = text.split(' ');
    return { githubId: i + 1, name: sure(name), lines: Number(lines), cost: Number(cost) };
  });
  const settings: Settings = {
    claude: { active: 'apiKey', apiKeyEnding: '7Q2A', subscriptionUntil: null, weeklyUse: null },
    spending: { month: '2026-12', spent: 6.4, limit: 20 },
    github: {
      repositories: 7,
      accounts: ['ada', 'market-team'],
      installUrl: 'https://github.com/settings/installations',
      visibilityUrl: null,
      organizations: [
        { name: 'market-team', admin: true, connected: true, installUrl: 'https://github.com/apps/a' },
        { name: 'open-tools', admin: false, connected: false, installUrl: 'https://github.com/apps/b' },
        { name: 'side-project', admin: true, connected: false, installUrl: 'https://github.com/apps/c' },
      ],
    },
  };
  if (scenario === 'disconnected')
    settings.claude = { active: null, apiKeyEnding: null, subscriptionUntil: null, weeklyUse: null };
  if (scenario === 'subscription')
    settings.claude = {
      active: 'subscription',
      apiKeyEnding: '7Q2A',
      subscriptionUntil: '2027-12-28T00:00:00.000Z',
      weeklyUse: 0.42,
    };
  for (const store of stores) {
    if (store.repository.id === 'docs-site') store.build = buildOf(store.map, 'explaining', 62);
    if (store.repository.id === 'docs-site' && scenario === 'subscription') store.build.weeklyUse = 0.42;
    if (store.repository.id === 'docs-site' && (scenario === 'stopped' || scenario === 'limit'))
      store.build = buildOf(store.map, scenario, 62);
    if (store.repository.id === 'docs-site' && scenario === 'reading')
      store.build = {
        ...buildOf(store.map, 'reading', 3),
        minutesLeft: null,
        map: { systems: [], components: [], links: [] },
      };
    if (store.repository.id === 'legacy-import')
      store.build = {
        ...buildOf(store.map, 'failed', 30),
        error: 'Claude refused the API key. Check it in Settings, then continue.',
      };
  }
  if (scenario === 'edited')
    stores[0]?.explanations.set('payments', {
      text: 'Charges cards and records the result. Finance checks these records every Monday, so never change a payment after it is saved.',
      writtenBy: 'owner',
      codeChanged: true,
      version: 'v2',
      suggestion: 'Charges cards and records the result. A charge can now be split across two cards.',
    });

  const inRepository = (
    method: string,
    store: Store,
    rest: string,
    query: URLSearchParams,
    body: Record<string, unknown>,
  ): Reply => {
    const { map, build } = store;
    if (method === 'DELETE' && !rest) {
      stores = stores.filter((other) => other !== store);
      return { status: 204 };
    }
    if (rest === 'map') return ok({ ...map, repository: store.repository });
    if (rest === 'lookups') return ok(store.lookups);
    if (rest === 'token') {
      store.repository = { ...store.repository, hasAgentToken: true };
      return ok({
        command: `claude mcp add --transport http software-mapper https://mapper.example.com/mcp/${store.repository.id} --header "Authorization: Bearer example-token-${Math.random().toString(36).slice(2, 10)}"`,
      });
    }
    if (rest === 'search') {
      const words = (query.get('q') ?? '')
        .toLowerCase()
        .split(/[^a-z]+/)
        .filter(Boolean);
      const score = (text: string) => words.filter((word) => text.split(' ').includes(word)).length;
      const best = store.parts.toSorted((a, b) => score(b.keywords) - score(a.keywords))[0];
      if (!best || !score(best.keywords)) return ok(null);
      const file = best.files.find(({ keywords }) => score(keywords));
      return ok({ componentId: best.id, fileId: file ? `${best.id}/${file.name}` : null });
    }
    if (rest === 'build') {
      if (build.state === 'explaining') {
        const percent = Math.min(100, build.percent + 2);
        store.build = {
          ...buildOf(map, percent === 100 ? 'done' : 'explaining', percent),
          weeklyUse: build.weeklyUse,
        };
        if (percent === 100)
          store.repository = { ...store.repository, status: 'ready', mappedAt: minutesAgo(0) };
      }
      return ok(build);
    }
    if (rest === 'build/stop' || rest === 'build/continue') {
      const stop = rest === 'build/stop';
      store.build = {
        ...buildOf(map, stop ? 'stopped' : 'explaining', build.percent),
        limit: build.limit + build.continueAdds,
      };
      store.repository = { ...store.repository, status: stop ? 'stopped' : 'building' };
      return ok(store.build);
    }
    const [, id = '', action] = rest.match(/^components\/([^/]+)(?:\/(.+))?$/) ?? [];
    const detail = detailOf(store, id);
    if (!detail) return fail(404, 'This component is no longer in the map.');
    if (!action) return ok(detail);
    if (action === 'files') {
      const all = filesOf(sure(store.parts.find((part) => part.id === id))).filter(({ path }) =>
        path.toLowerCase().includes((query.get('q') ?? '').toLowerCase()),
      );
      const start = Number(query.get('after') ?? 0);
      return ok({
        files: all.slice(start, start + 25),
        next: all.length > start + 25 ? String(start + 25) : null,
      });
    }
    const old = detail.explanation;
    const claudeText = old.suggestion ?? sure(store.parts.find((part) => part.id === id)).text;
    const next: Explanation =
      action === 'explanation'
        ? { ...unchanged, text: String(body.text), writtenBy: 'owner' }
        : action === 'explanation/keep'
          ? { ...old, codeChanged: false, suggestion: null }
          : { ...unchanged, text: claudeText, writtenBy: 'claude' };
    store.explanations.set(id, next);
    return ok(next);
  };

  return (method: string, address: string, body: Record<string, unknown> = {}): Reply => {
    const { pathname, searchParams } = new URL(address, 'http://fake');
    const path = decodeURIComponent(pathname).replace(/^\/api/, '');
    if (path === '/session')
      return ok(session === 'signedIn' ? { state: session, login: 'owner' } : { state: session });
    if (path === '/setup')
      return body.code === 'example-code'
        ? ok({
            postUrl: 'https://github.com/settings/apps/new?state=example',
            manifest: '{"name":"Software Mapper"}',
            state: 'example',
          })
        : fail(400, 'That code is wrong. Copy it again from the server log.');
    if (session !== 'signedIn') return fail(401, 'Sign in first.');
    if (path === '/auth/signout') {
      session = 'signedOut';
      return { status: 204 };
    }
    if (scenario === 'broken') return fail(500, 'The database can’t be reached.');
    if (path === '/repositories' && method === 'GET')
      return ok(
        stores.map(({ repository, build }) => {
          const { components } = build.map;
          const size = {
            lines: components.reduce((sum, { lines }) => sum + lines, 0),
            parts: components.length,
            partsDone: components.filter(({ state }) => state === 'done').length,
          };
          return { ...repository, size };
        }),
      );
    if (path === '/repositories') {
      const chosen = available.find(({ githubId }) => githubId === body.githubId);
      if (!chosen) return fail(404, 'GitHub no longer lets this app read that repository.');
      const store = makeStore(repository(chosen.name, 'building', null), market.components, systems, false);
      store.build = buildOf(store.map, 'explaining', 0);
      stores.push(store);
      return { status: 201, body: store.repository };
    }
    if (path === '/repositories/available')
      return ok(
        scenario === 'empty'
          ? []
          : available.filter(({ name }) => !stores.some((store) => store.repository.id === name)),
      );
    const estimate = path.match(/^\/repositories\/available\/(\d+)\/estimate$/);
    if (estimate) {
      const chosen = available.find(({ githubId }) => githubId === Number(estimate[1]));
      const folders = [
        ['src/pages', 9800],
        ['src/account', 5200],
        ['src/jobs', 4100],
        ['src/data', 3300],
      ].map(([folder, lines]) => ({ path: folder, lines }));
      return chosen
        ? ok({ state: 'ready', estimate: { ...chosen, folders } })
        : fail(404, 'GitHub no longer lets this app read that repository.');
    }
    if (path.startsWith('/settings')) {
      if (path === '/settings/limit') settings.spending.limit = Number(body.limit);
      if (path === '/settings/claude/active')
        settings.claude.active = body.access as Settings['claude']['active'];
      if (path === '/settings/claude') {
        settings.claude.active = body.access as Settings['claude']['active'];
        if (body.access === 'apiKey') settings.claude.apiKeyEnding = String(body.value).slice(-4);
        else settings.claude.subscriptionUntil = new Date(Date.now() + 365 * 86_400_000).toISOString();
      }
      return ok(structuredClone(settings));
    }
    const [, id, rest = ''] = path.match(/^\/repositories\/([^/]+)(?:\/(.+))?$/) ?? [];
    const store = stores.find((candidate) => candidate.repository.id === id);
    return store
      ? inRepository(method, store, rest, searchParams, body)
      : fail(404, 'This repository doesn’t have a map.');
  };
}
