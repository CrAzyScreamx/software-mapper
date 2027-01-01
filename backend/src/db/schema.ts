import type { Lookup } from 'shared/api';
import { sql, type SQL } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  customType,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
} from 'drizzle-orm/pg-core';

const tsvector = customType<{ data: string }>({ dataType: () => 'tsvector' });

const id = () => uuid().primaryKey().defaultRandom();
const singleRow = () => integer().primaryKey().default(1);
const time = () => timestamp({ withTimezone: true });
const createdAt = () => time().notNull().defaultNow();
const money = () => numeric({ precision: 12, scale: 6, mode: 'number' });

// ---- Owner, GitHub and settings (core). Columns ending in "Encrypted" go through db/encryption.ts.

/** The one-time setup code, then the one-time state of GitHub's manifest flow. */
export const setup = pgTable(
  'setup',
  { id: singleRow(), codeHash: text(), stateHash: text(), stateExpiresAt: time() },
  (t) => [check('setup_single_row', sql`${t.id} = 1`)],
);

/** `admin`: may install the app there without asking. */
export type Membership = { id: number; name: string; admin: boolean };

export const owner = pgTable(
  'owner',
  {
    id: singleRow(),
    githubId: bigint({ mode: 'number' }).notNull(),
    login: text().notNull(),
    /** GitHub's numbers of the organizations that have the app and that the owner could open at the last sign-in. */
    organizations: bigint({ mode: 'number' }).array().notNull().default([]),
    /** Every organization the owner belonged to at the last sign-in, to offer the ones without the app. */
    memberships: jsonb().$type<Membership[]>().notNull().default([]),
  },
  (t) => [check('owner_single_row', sql`${t.id} = 1`)],
);

export const sessions = pgTable('sessions', {
  tokenHash: text().primaryKey(),
  createdAt: createdAt(),
  expiresAt: time().notNull(),
});

export const githubApp = pgTable(
  'github_app',
  {
    id: singleRow(),
    appId: bigint({ mode: 'number' }).notNull(),
    slug: text().notNull(),
    clientId: text().notNull(),
    clientSecretEncrypted: text().notNull(),
    privateKeyEncrypted: text().notNull(),
    webhookSecretEncrypted: text().notNull(),
  },
  (t) => [check('github_app_single_row', sql`${t.id} = 1`)],
);

export const settings = pgTable(
  'settings',
  {
    id: singleRow(),
    claudeAccess: text({ enum: ['apiKey', 'subscription'] }),
    apiKeyEncrypted: text(),
    apiKeyEnding: text(),
    subscriptionTokenEncrypted: text(),
    subscriptionUntil: time(),
    monthlyLimit: money().notNull().default(20),
  },
  (t) => [check('settings_single_row', sql`${t.id} = 1`)],
);

/** Kept apart from builds, so deleting a repository doesn't lower the month's total. */
export const spending = pgTable('spending', {
  /** `YYYY-MM`, in UTC. */
  month: text().primaryKey(),
  spent: money().notNull().default(0),
});

// ---- Repositories, jobs and builds

export const repositories = pgTable('repositories', {
  id: id(),
  githubId: bigint({ mode: 'number' }).notNull().unique(),
  installationId: bigint({ mode: 'number' }).notNull(),
  /** `owner/name` */
  name: text().notNull(),
  /** Used in `/mcp/<slug>`. */
  slug: text().notNull().unique(),
  defaultBranch: text().notNull(),
  /** Written by core only. The worker derives it from the build's state when a job ends. */
  status: text({ enum: ['ready', 'building', 'stale', 'stopped', 'failed'] }).notNull(),
  error: text(),
  /** The commit the finished map describes. */
  mappedCommit: text(),
  mappedAt: time(),
  /** The newest commit seen on the default branch. */
  latestCommit: text(),
  /** What the owner allowed for one build. Updates get the same. */
  buildLimit: money().notNull().default(20),
  /** Code files that are not on the map: generated, too large or unreadable. Written by maps. */
  leftOutFiles: integer().notNull().default(0),
  agentTokenHash: text(),
  createdAt: createdAt(),
});

const repositoryId = () =>
  uuid()
    .notNull()
    .references(() => repositories.id, { onDelete: 'cascade' });

export const jobs = pgTable(
  'jobs',
  {
    id: id(),
    kind: text({ enum: ['build', 'update'] }).notNull(),
    repositoryId: repositoryId(),
    status: text({ enum: ['queued', 'running', 'done', 'failed', 'cancelled'] })
      .notNull()
      .default('queued'),
    attempts: integer().notNull().default(0),
    runAfter: time().notNull().defaultNow(),
    /** A running job whose lease has passed belongs to a worker that died, and is taken again. */
    leaseUntil: time(),
    /** New for each claim, so a worker that lost its lease can't finish someone else's run. */
    claim: uuid(),
    error: text(),
    /** Explained components at the last failure. More of them means the job moves forward, however often it fails. */
    partsDone: integer().notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    index().on(t.repositoryId),
    index().on(t.status, t.runAfter),
    uniqueIndex('jobs_one_queued')
      .on(t.repositoryId)
      .where(sql`${t.status} = 'queued'`),
    uniqueIndex('jobs_one_running')
      .on(t.repositoryId)
      .where(sql`${t.status} = 'running'`),
  ],
);

/**
 * Core inserts the row before the job runs, and `commit` just before `runBuild` or `runUpdate`. Those use the newest
 * row of the repository and write everything after that. A row that isn't done is continued, not restarted.
 */
export const builds = pgTable(
  'builds',
  {
    id: id(),
    repositoryId: repositoryId(),
    kind: text({ enum: ['build', 'update'] }).notNull(),
    state: text({
      enum: ['queued', 'reading', 'grouping', 'explaining', 'indexing', 'stopped', 'limit', 'failed', 'done'],
    })
      .notNull()
      .default('reading'),
    commit: text(),
    percent: integer().notNull().default(0),
    spent: money().notNull().default(0),
    /** Held for calls in flight, so a crash can't lose sight of them. */
    reserved: money().notNull().default(0),
    limit: money().notNull(),
    minutesLeft: integer(),
    /** 0 to 1, subscription only. */
    weeklyUse: doublePrecision(),
    error: text(),
    createdAt: createdAt(),
    finishedAt: time(),
  },
  (t) => [index().on(t.repositoryId, t.createdAt)],
);

// ---- The map (maps)

export const systems = pgTable(
  'systems',
  {
    id: id(),
    repositoryId: repositoryId(),
    name: text().notNull(),
    explanation: text().notNull().default(''),
    position: integer().notNull(),
  },
  (t) => [index().on(t.repositoryId)],
);

export const components = pgTable(
  'components',
  {
    id: id(),
    repositoryId: repositoryId(),
    systemId: uuid()
      .notNull()
      .references(() => systems.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    position: integer().notNull(),
    lines: integer().notNull().default(0),
    state: text({ enum: ['done', 'explaining', 'waiting'] })
      .notNull()
      .default('waiting'),
    /** The folders grouped into this component, so new files find their place. */
    folders: text().array().notNull().default([]),
    /** Hash of the component's code now. Differs from `explainedHash` when it must be explained again. */
    codeHash: text(),
    /** Claude's newest text and the code it was written for. Never holds the owner's words. */
    explanation: text().notNull().default(''),
    explainedHash: text(),
    /** The owner's text; null when Claude's is in use. */
    ownerText: text(),
    /** The `codeHash` the owner last saw. When it differs, the code changed under the owner's text. */
    ownerSawHash: text(),
  },
  (t) => [index().on(t.repositoryId), index().on(t.systemId)],
);

export type DescribedFunction = { name: string; startLine: number; endLine: number; text: string };

export const files = pgTable(
  'files',
  {
    id: id(),
    repositoryId: repositoryId(),
    componentId: uuid().references(() => components.id, { onDelete: 'set null' }),
    path: text().notNull(),
    language: text(),
    lines: integer().notNull(),
    /** Hash of `content`, to find changed files. */
    hash: text().notNull(),
    /** The code with secrets already hidden. The copy from GitHub is deleted, so answers read this. */
    content: text().notNull(),
    /** The parser recovered from errors in this file. */
    misread: boolean().notNull().default(false),
    explanation: text().notNull().default(''),
    /** What Claude said about the functions that matter most. Kept here, because symbols are made anew each time. */
    functions: jsonb().$type<DescribedFunction[]>().notNull().default([]),
  },
  (t) => [uniqueIndex().on(t.repositoryId, t.path), index().on(t.componentId)],
);

const fileId = () =>
  uuid()
    .notNull()
    .references(() => files.id, { onDelete: 'cascade' });

export const symbols = pgTable(
  'symbols',
  {
    id: id(),
    repositoryId: repositoryId(),
    fileId: fileId(),
    name: text().notNull(),
    /** Such as function, class, method. */
    kind: text().notNull(),
    startLine: integer().notNull(),
    endLine: integer().notNull(),
  },
  (t) => [index().on(t.fileId), index().on(t.repositoryId, t.name)],
);

/** Written by the parser only. The weight of a component link is the sum of these. */
export const connections = pgTable(
  'connections',
  {
    id: id(),
    repositoryId: repositoryId(),
    kind: text({ enum: ['import', 'call'] }).notNull(),
    fromFileId: fileId(),
    toFileId: fileId(),
    fromSymbolId: uuid().references(() => symbols.id, { onDelete: 'cascade' }),
    toSymbolId: uuid().references(() => symbols.id, { onDelete: 'cascade' }),
    /** How many places in the code do so. */
    weight: integer().notNull().default(1),
    /** Anything less than certain is kept, and never drawn as a fact. */
    certainty: text({ enum: ['certain', 'likely'] }).notNull(),
  },
  (t) => [
    index().on(t.repositoryId),
    index().on(t.fromFileId),
    index().on(t.toFileId),
    index().on(t.fromSymbolId),
    index().on(t.toSymbolId),
  ],
);

/** Packages and services a file uses, by name only. */
export const outsideConnections = pgTable(
  'outside_connections',
  {
    id: id(),
    repositoryId: repositoryId(),
    fileId: fileId(),
    name: text().notNull(),
  },
  (t) => [index().on(t.repositoryId), uniqueIndex().on(t.fileId, t.name)],
);

// ---- Search and lookups (maps)

/**
 * What search reads: a piece of code, a component's explanation (then `fileId` is null), or what is said about a
 * file or, with lines, a function. Only a piece of code has no `componentId`: its file says where it belongs.
 * There is no vector index: a scan of one repository is exact and quick enough, while an
 * index over all repositories loses results once they are filtered to one.
 */
export const chunks = pgTable(
  'chunks',
  {
    id: id(),
    repositoryId: repositoryId(),
    componentId: uuid().references(() => components.id, { onDelete: 'cascade' }),
    fileId: uuid().references(() => files.id, { onDelete: 'cascade' }),
    startLine: integer(),
    endLine: integer(),
    /** Names and paths, also split into words (`getUserName` → `get user name`). Search with the `english` config. */
    names: text().notNull().default(''),
    text: text().notNull(),
    search: tsvector()
      .notNull()
      .generatedAlwaysAs(
        (): SQL =>
          sql`setweight(to_tsvector('english', ${chunks.names}), 'A') || setweight(to_tsvector('english', ${chunks.text}), 'B')`,
      ),
    embedding: vector({ dimensions: 384 }),
  },
  (t) => [
    index().on(t.repositoryId),
    index().on(t.componentId),
    index().on(t.fileId),
    index().using('gin', t.search),
  ],
);

/** The exact answer is stored, so history stays true after the map changes. */
export const lookups = pgTable(
  'lookups',
  {
    id: id(),
    repositoryId: repositoryId(),
    question: text().notNull(),
    askedAt: createdAt(),
    answer: jsonb().$type<NonNullable<Lookup['answer']>>(),
    closest: jsonb().$type<NonNullable<Lookup['closest']>>(),
  },
  (t) => [index().on(t.repositoryId, t.askedAt)],
);
