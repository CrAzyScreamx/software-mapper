/** The JSON the server sends and the web app reads. Dates are ISO strings, money is US dollars. */

export type Session = { state: 'setup' | 'signedOut' } | { state: 'signedIn'; login: string };

export type RepositoryStatus = 'ready' | 'building' | 'stale' | 'stopped' | 'failed';
export type Repository = {
  id: string;
  name: string;
  status: RepositoryStatus;
  mappedAt: string | null;
  error: string | null;
  hasAgentToken: boolean;
  /** Of the map as it is now, also while it is built. Only in the list of repositories. */
  size?: { lines: number; parts: number; partsDone: number };
};
export type AvailableRepository = { githubId: number; name: string; lines: number; cost: number };
export type Estimate = {
  githubId: number;
  name: string;
  lines: number;
  cost: number;
  folders: { path: string; lines: number }[];
};
/** Counting copies and reads the code, which can take minutes. Ask again until it is ready. */
export type EstimateAnswer = { state: 'counting' } | { state: 'ready'; estimate: Estimate };
export type StartBuild = { githubId: number; limit: number };

export type ComponentState = 'done' | 'explaining' | 'waiting';
export type System = { id: string; name: string; explanation: string };
export type Component = { id: string; systemId: string; name: string; lines: number; state: ComponentState };
/** `from` uses `to`. `weight` is how many places in the code do so. */
export type Link = { from: string; to: string; weight: number };
export type SourceFile = { id: string; componentId: string; path: string; lines: number };
export type CodeMap = {
  repository: Repository;
  systems: System[];
  components: Component[];
  links: Link[];
  files: SourceFile[];
};

export type BuildState =
  'queued' | 'reading' | 'grouping' | 'explaining' | 'indexing' | 'stopped' | 'limit' | 'failed' | 'done';
export type Build = {
  state: BuildState;
  percent: number;
  spent: number;
  limit: number;
  minutesLeft: number | null;
  /** Share of the weekly Claude use that is gone, 0 to 1. Only with a subscription. */
  weeklyUse: number | null;
  /** Files the parser could read only partly. */
  misreadFiles: number;
  /** Code files left out: generated, too large or unreadable. */
  leftOutFiles: number;
  /** Name of the repository this build waits for, while queued. */
  waitingFor: string | null;
  /** What Continue adds to the limit. 0 unless the build stopped at its own limit. */
  continueAdds: number;
  error: string | null;
  map: Omit<CodeMap, 'repository' | 'files'>;
};

export type Snippet = {
  fileId: string;
  path: string;
  startLine: number;
  code: string;
  /** What the file does, in one sentence. */
  about?: string;
  /** Only when it is of another component than the answer. */
  component?: string;
};
/** Lines in a file, with the function they are in. `code` is set for a single line. */
export type Place = { path: string; startLine: number; endLine: number; name: string; code?: string };
export type FileDetail = {
  id: string;
  path: string;
  lines: number;
  explanation: string;
  snippet: Snippet | null;
};
export type Explanation = {
  text: string;
  writtenBy: 'claude' | 'owner';
  /** The code changed after the owner's edit, or is gone when the component has no files. */
  codeChanged: boolean;
  /** Claude's text for the newer code. Null until it exists. */
  suggestion: string | null;
  /** Which code the owner is looking at. Sent back with an edit, so a change in between is still flagged. */
  version: string;
};
export type ComponentDetail = {
  id: string;
  name: string;
  system: { id: string; name: string };
  lines: number;
  explanation: Explanation;
  uses: { id: string; name: string }[];
  usedBy: { id: string; name: string }[];
  outside: string[];
  fileCount: number;
  /** The first 20, main file first. The rest comes from FilePage. */
  files: FileDetail[];
};
/** At most 100 files. `next` goes back as `after`. */
export type FilePage = { files: FileDetail[]; next: string | null };

export type SaveExplanation = { text: string; version: string };
export type KeepExplanation = { version: string };

export type SearchHit = { componentId: string; fileId: string | null } | null;
export type Lookup = {
  id: string;
  question: string;
  askedAt: string;
  /** Null when nothing matched. */
  answer: {
    componentId: string;
    name: string;
    explanation: string;
    uses: { id: string; name: string }[];
    usedBy: { id: string; name: string }[];
    /** Other components that have code in `snippets`, each with the start of its explanation. */
    others?: { id: string; name: string; explanation: string }[];
    snippets: Snippet[];
    /** Words of the question that are nowhere in the repository. Older lookups lack this, `mentions` and `more`. */
    unknown?: string[];
    /** Where a name from the question is used. */
    mentions?: Place[];
    /** Limits and defaults of the files in `snippets`, set outside the code shown. */
    constants?: Place[];
    /** Related code that is not in `snippets`. */
    more?: Place[];
  } | null;
  /** Set when nothing matched. */
  closest: { componentId: string; name: string } | null;
};

export type ClaudeAccess = 'apiKey' | 'subscription';
export type Settings = {
  claude: {
    active: ClaudeAccess | null;
    apiKeyEnding: string | null;
    subscriptionUntil: string | null;
    weeklyUse: number | null;
  };
  spending: { month: string; spent: number; limit: number };
  github: {
    repositories: number;
    /** Whose repositories they are. */
    accounts: string[];
    installUrl: string;
    /** Where the app is made public, if it is still private: then no organization can add it. */
    visibilityUrl: string | null;
    /** The owner's organizations at the last sign-in. `admin`: may add the app without asking. */
    organizations: { name: string; admin: boolean; connected: boolean; installUrl: string }[];
  };
};
export type AgentCommand = { command: string };

export type ApiError = { error: string };

/** The form the browser posts to GitHub to create the app. */
export type SetupForm = { postUrl: string; manifest: string; state: string };
