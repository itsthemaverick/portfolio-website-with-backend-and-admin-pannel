import projectsFallback, { type Project } from '@/data/projects';

export const GITHUB_USERNAME = 'itsthemaverick';
export const GITHUB_PROFILE_URL = `https://github.com/${GITHUB_USERNAME}`;

const CACHE_TTL_MS = 3 * 60 * 1000;
const README_CACHE_TTL_MS = 5 * 60 * 1000;
const ACTIVE_WINDOW_DAYS = 60;
const DAY_MS = 24 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 8000;

export interface GitHubUserSummary {
  login: string;
  name: string;
  bio: string | null;
  avatarUrl: string;
  htmlUrl: string;
  publicRepos: number;
  followers: number;
  following: number;
}

export interface LiveGitHubRepo {
  id: number;
  name: string;
  fullName: string;
  displayTitle: string;
  description: string | null;
  htmlUrl: string;
  homepage: string | null;
  cloneUrl: string;
  language: string | null;
  topics: string[];
  stargazersCount: number;
  forksCount: number;
  watchersCount: number;
  openIssuesCount: number;
  sizeKb: number;
  defaultBranch: string;
  license: string | null;
  createdAt: string;
  updatedAt: string;
  pushedAt: string;
  fork: boolean;
  archived: boolean;
  isActive: boolean;
}

export interface GitHubActivityEvent {
  id: string;
  type: string;
  label: string;
  repoName: string;
  repoUrl: string;
  createdAt: string;
  detail: string | null;
}

export interface LanguageStat {
  language: string;
  count: number;
  percentage: number;
  color: string;
}

export interface GitHubProjectsPayload {
  source: 'github' | 'cache' | 'fallback';
  rateLimited: boolean;
  errorMessage: string | null;
  syncedAt: string;
  user: GitHubUserSummary;
  repos: LiveGitHubRepo[];
  events: GitHubActivityEvent[];
  languages: LanguageStat[];
  stats: {
    publicRepos: number;
    totalStars: number;
    totalForks: number;
    activeRepos: number;
    originalRepos: number;
  };
}

interface RawGitHubUser {
  login?: string;
  name?: string | null;
  bio?: string | null;
  avatar_url?: string;
  html_url?: string;
  public_repos?: number;
  followers?: number;
  following?: number;
}

interface RawGitHubRepo {
  id: number;
  name: string;
  full_name: string;
  description: string | null;
  html_url: string;
  homepage: string | null;
  clone_url: string;
  language: string | null;
  topics?: string[];
  stargazers_count: number;
  forks_count: number;
  watchers_count?: number;
  open_issues_count: number;
  size: number;
  default_branch: string;
  license?: { spdx_id?: string | null; name?: string | null } | null;
  created_at: string;
  updated_at: string;
  pushed_at: string;
  fork: boolean;
  archived: boolean;
  private?: boolean;
}

interface RawGitHubEvent {
  id: string;
  type: string;
  repo?: { name?: string };
  created_at: string;
  payload?: {
    action?: string;
    ref?: string;
    ref_type?: string;
    size?: number;
    commits?: unknown[];
    pull_request?: { title?: string; number?: number };
  };
}

const LANGUAGE_COLORS: Record<string, string> = {
  Python: '#3572A5',
  C: '#555555',
  'C++': '#f34b7d',
  TypeScript: '#3178c6',
  JavaScript: '#d9b51c',
  HTML: '#e34c26',
  CSS: '#663399',
  'Jupyter Notebook': '#da5b0b',
  Batchfile: '#7e8f38',
  Shell: '#4f8f45',
  Rust: '#dea584',
  Go: '#00add8',
};

export function languageColor(language: string | null): string {
  if (!language) return '#74747c';
  return LANGUAGE_COLORS[language] ?? '#74747c';
}

export function humanizeRepoName(name: string): string {
  const cleaned = name
    .replace(/^[-_]+|[-_]+$/g, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return cleaned || name;
}

export function isRecentlyActive(
  pushedAt: string,
  nowMs: number = Date.now(),
): boolean {
  const pushedMs = Date.parse(pushedAt);
  if (Number.isNaN(pushedMs)) return false;
  return nowMs - pushedMs <= ACTIVE_WINDOW_DAYS * DAY_MS;
}

function normalizeHomepage(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const withProtocol = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    const parsed = new URL(withProtocol);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function computeLanguageStats(repos: LiveGitHubRepo[]): LanguageStat[] {
  const counts = new Map<string, number>();
  let totalWithLang = 0;

  for (const repo of repos) {
    if (!repo.language) continue;
    totalWithLang += 1;
    counts.set(repo.language, (counts.get(repo.language) ?? 0) + 1);
  }

  if (totalWithLang === 0) return [];

  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([language, count]) => ({
      language,
      count,
      percentage: Math.round((count / totalWithLang) * 1000) / 10,
      color: languageColor(language),
    }));
}

function formatEventSummary(event: RawGitHubEvent): GitHubActivityEvent | null {
  const fullRepo = event.repo?.name;
  if (!fullRepo) return null;

  const shortRepo = fullRepo.replace(`${GITHUB_USERNAME}/`, '');
  const repoUrl = `https://github.com/${fullRepo}`;

  switch (event.type) {
    case 'PushEvent': {
      const commitCount =
        event.payload?.size ?? event.payload?.commits?.length ?? 1;
      const branch = event.payload?.ref?.replace('refs/heads/', '');
      return {
        id: event.id,
        type: event.type,
        label: 'Push',
        repoName: shortRepo,
        repoUrl,
        createdAt: event.created_at,
        detail: `${commitCount} ${commitCount === 1 ? 'commit' : 'commits'}${branch ? ` to ${branch}` : ''}`,
      };
    }
    case 'PullRequestEvent': {
      const action = event.payload?.action ?? 'updated';
      const prNum = event.payload?.pull_request?.number;
      return {
        id: event.id,
        type: event.type,
        label: 'Pull Request',
        repoName: shortRepo,
        repoUrl,
        createdAt: event.created_at,
        detail: prNum ? `${action} #${prNum}` : action,
      };
    }
    case 'CreateEvent': {
      const refType = event.payload?.ref_type ?? 'repository';
      const ref = event.payload?.ref;
      return {
        id: event.id,
        type: event.type,
        label: 'Created',
        repoName: shortRepo,
        repoUrl,
        createdAt: event.created_at,
        detail: ref ? `${refType} ${ref}` : refType,
      };
    }
    case 'ReleaseEvent':
      return {
        id: event.id,
        type: event.type,
        label: 'Release',
        repoName: shortRepo,
        repoUrl,
        createdAt: event.created_at,
        detail: event.payload?.action ?? 'published',
      };
    case 'WatchEvent':
      return {
        id: event.id,
        type: event.type,
        label: 'Starred',
        repoName: shortRepo,
        repoUrl,
        createdAt: event.created_at,
        detail: null,
      };
    case 'ForkEvent':
      return {
        id: event.id,
        type: event.type,
        label: 'Forked',
        repoName: shortRepo,
        repoUrl,
        createdAt: event.created_at,
        detail: null,
      };
    default:
      return {
        id: event.id,
        type: event.type,
        label: event.type.replace(/Event$/, ''),
        repoName: shortRepo,
        repoUrl,
        createdAt: event.created_at,
        detail: event.payload?.action ?? null,
      };
  }
}

export function normalizeGitHubRepos(
  rawRepos: RawGitHubRepo[],
  nowMs: number = Date.now(),
): LiveGitHubRepo[] {
  return rawRepos
    .filter((repo) => !repo.private)
    .map((repo) => {
      const pushedAt = repo.pushed_at || repo.updated_at || repo.created_at;
      const rawLicense = repo.license?.spdx_id;
      const license =
        rawLicense && rawLicense !== 'NOASSERTION' ? rawLicense : null;

      return {
        id: repo.id,
        name: repo.name,
        fullName: repo.full_name,
        displayTitle: humanizeRepoName(repo.name),
        description: repo.description?.trim() ? repo.description.trim() : null,
        htmlUrl: repo.html_url,
        homepage: normalizeHomepage(repo.homepage),
        cloneUrl: repo.clone_url,
        language: repo.language,
        topics: Array.isArray(repo.topics) ? repo.topics : [],
        stargazersCount: repo.stargazers_count ?? 0,
        forksCount: repo.forks_count ?? 0,
        watchersCount: repo.watchers_count ?? 0,
        openIssuesCount: repo.open_issues_count ?? 0,
        sizeKb: repo.size ?? 0,
        defaultBranch: repo.default_branch || 'main',
        license,
        createdAt: repo.created_at,
        updatedAt: repo.updated_at,
        pushedAt,
        fork: Boolean(repo.fork),
        archived: Boolean(repo.archived),
        isActive: !repo.archived && isRecentlyActive(pushedAt, nowMs),
      };
    })
    .sort((a, b) => Date.parse(b.pushedAt) - Date.parse(a.pushedAt));
}

function repoSlugFromUrl(url: string | undefined): string | null {
  if (!url) return null;
  const match = url.match(/github\.com\/[^/]+\/([^/#?]+)/i);
  return match ? match[1] : null;
}

export function buildFallbackPayload(
  options: { rateLimited?: boolean; errorMessage?: string | null } = {},
): GitHubProjectsPayload {
  const repoBacked = projectsFallback.filter((item) =>
    Boolean(item.sourceRepository),
  );

  const repos: LiveGitHubRepo[] = repoBacked.map((project, index) => {
    const slug =
      repoSlugFromUrl(project.sourceRepository) ??
      project.title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const pushedIso = `${project.endDate ?? project.date}T00:00:00Z`;
    const createdIso = `${project.date}T00:00:00Z`;
    const language = project.tech?.[0] ?? null;

    return {
      id: index + 1,
      name: slug,
      fullName: `${GITHUB_USERNAME}/${slug}`,
      displayTitle: project.title,
      description: project.desc,
      htmlUrl: project.link ?? `${GITHUB_PROFILE_URL}/${slug}`,
      homepage: null,
      cloneUrl: `${GITHUB_PROFILE_URL}/${slug}.git`,
      language,
      topics: (project.tech ?? [])
        .slice(1)
        .map((t) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-')),
      stargazersCount: 0,
      forksCount: 0,
      watchersCount: 0,
      openIssuesCount: 0,
      sizeKb: 0,
      defaultBranch: 'main',
      license: null,
      createdAt: createdIso,
      updatedAt: pushedIso,
      pushedAt: pushedIso,
      fork: false,
      archived: project.status === 'archive',
      isActive: Boolean(project.ongoing),
    };
  });

  return {
    source: 'fallback',
    rateLimited: Boolean(options.rateLimited),
    errorMessage:
      options.errorMessage ??
      'Showing curated repository snapshot while GitHub API is unreachable.',
    syncedAt: new Date().toISOString(),
    user: {
      login: GITHUB_USERNAME,
      name: 'Yashraj Bhogade Patil',
      bio: 'Developing since 2018',
      avatarUrl: '/images/me.jpg',
      htmlUrl: GITHUB_PROFILE_URL,
      publicRepos: repos.length,
      followers: 0,
      following: 0,
    },
    repos,
    events: [],
    languages: computeLanguageStats(repos),
    stats: {
      publicRepos: repos.length,
      totalStars: 0,
      totalForks: 0,
      activeRepos: repos.filter((r) => r.isActive).length,
      originalRepos: repos.length,
    },
  };
}

/**
 * Curated organization, leadership, and event entries from `src/data/projects.ts`
 * that do not live in standalone personal GitHub repositories.
 */
export function getOrganizationProjects(): Project[] {
  return projectsFallback.filter((project) => !project.sourceRepository);
}

interface CacheEntry {
  expiresAt: number;
  payload: GitHubProjectsPayload;
}

interface ReadmeCacheEntry {
  expiresAt: number;
  content: string | null;
}

let cachedProjects: CacheEntry | null = null;
const readmeCache = new Map<string, ReadmeCacheEntry>();

export function resetGitHubProjectsCache(): void {
  cachedProjects = null;
  readmeCache.clear();
}

function buildGitHubHeaders(
  accept = 'application/vnd.github.v3+json',
): HeadersInit {
  const token = process.env.GITHUB_TOKEN?.trim();
  return {
    Accept: accept,
    'User-Agent': `${GITHUB_USERNAME}-portfolio`,
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchGitHubProjects(
  options: { forceRefresh?: boolean } = {},
): Promise<GitHubProjectsPayload> {
  const nowMs = Date.now();
  if (
    !options.forceRefresh &&
    cachedProjects &&
    nowMs < cachedProjects.expiresAt
  ) {
    return {
      ...cachedProjects.payload,
      source: 'cache',
    };
  }

  try {
    const headers = buildGitHubHeaders();
    const [userRes, reposRes, eventsRes] = await Promise.all([
      fetchWithTimeout(`https://api.github.com/users/${GITHUB_USERNAME}`, {
        headers,
        cache: 'no-store',
      }),
      fetchWithTimeout(
        `https://api.github.com/users/${GITHUB_USERNAME}/repos?sort=pushed&per_page=100&type=owner`,
        {
          headers,
          cache: 'no-store',
        },
      ),
      fetchWithTimeout(
        `https://api.github.com/users/${GITHUB_USERNAME}/events/public?per_page=20`,
        {
          headers,
          cache: 'no-store',
        },
      ).catch(() => null),
    ]);

    const rateLimited =
      userRes.status === 403 ||
      userRes.status === 429 ||
      reposRes.status === 403 ||
      reposRes.status === 429;

    if (!reposRes.ok) {
      if (cachedProjects) {
        return {
          ...cachedProjects.payload,
          source: 'cache',
          rateLimited,
          errorMessage: rateLimited
            ? 'GitHub API rate limit reached; showing latest synced snapshot.'
            : `GitHub API returned ${reposRes.status}; showing latest synced snapshot.`,
        };
      }
      return buildFallbackPayload({
        rateLimited,
        errorMessage: rateLimited
          ? 'GitHub API rate limit reached; showing curated fallback register.'
          : `GitHub API returned ${reposRes.status}; showing curated fallback register.`,
      });
    }

    const rawRepos = (await reposRes.json()) as unknown;
    if (!Array.isArray(rawRepos)) {
      throw new Error('Unexpected GitHub repositories payload.');
    }

    const rawUser: RawGitHubUser = userRes.ok
      ? ((await userRes.json()) as RawGitHubUser)
      : {};

    let events: GitHubActivityEvent[] = [];
    if (eventsRes && eventsRes.ok) {
      const rawEvents = (await eventsRes.json()) as unknown;
      if (Array.isArray(rawEvents)) {
        events = rawEvents
          .map((ev) => formatEventSummary(ev as RawGitHubEvent))
          .filter((ev): ev is GitHubActivityEvent => ev !== null)
          .slice(0, 8);
      }
    }

    const repos = normalizeGitHubRepos(rawRepos as RawGitHubRepo[], nowMs);
    const languages = computeLanguageStats(repos);
    const totalStars = repos.reduce((sum, r) => sum + r.stargazersCount, 0);
    const totalForks = repos.reduce((sum, r) => sum + r.forksCount, 0);

    const payload: GitHubProjectsPayload = {
      source: 'github',
      rateLimited: false,
      errorMessage: null,
      syncedAt: new Date(nowMs).toISOString(),
      user: {
        login: rawUser.login || GITHUB_USERNAME,
        name: rawUser.name || 'Yashraj Bhogade Patil',
        bio: rawUser.bio ?? null,
        avatarUrl: rawUser.avatar_url || '/images/me.jpg',
        htmlUrl: rawUser.html_url || GITHUB_PROFILE_URL,
        publicRepos: rawUser.public_repos ?? repos.length,
        followers: rawUser.followers ?? 0,
        following: rawUser.following ?? 0,
      },
      repos,
      events,
      languages,
      stats: {
        publicRepos: rawUser.public_repos ?? repos.length,
        totalStars,
        totalForks,
        activeRepos: repos.filter((r) => r.isActive).length,
        originalRepos: repos.filter((r) => !r.fork).length,
      },
    };

    cachedProjects = {
      expiresAt: nowMs + CACHE_TTL_MS,
      payload,
    };

    return payload;
  } catch (error) {
    if (cachedProjects) {
      return {
        ...cachedProjects.payload,
        source: 'cache',
        rateLimited: false,
        errorMessage:
          'Unable to reach GitHub right now; showing latest cached snapshot.',
      };
    }

    const reason =
      error instanceof Error ? error.message : 'GitHub request failed';
    return buildFallbackPayload({
      rateLimited: false,
      errorMessage: `Unable to reach GitHub (${reason}); showing curated fallback register.`,
    });
  }
}

export interface RepoReadmeResult {
  repo: string;
  content: string | null;
  available: boolean;
  error?: string;
}

const VALID_REPO_NAME = /^[A-Za-z0-9._-]+$/;

export async function fetchGitHubRepoReadme(
  repoName: string,
): Promise<RepoReadmeResult> {
  if (!VALID_REPO_NAME.test(repoName)) {
    return {
      repo: repoName,
      content: null,
      available: false,
      error: 'Invalid repository name.',
    };
  }

  const nowMs = Date.now();
  const cached = readmeCache.get(repoName);
  if (cached && nowMs < cached.expiresAt) {
    return {
      repo: repoName,
      content: cached.content,
      available: cached.content !== null,
    };
  }

  try {
    const res = await fetchWithTimeout(
      `https://api.github.com/repos/${GITHUB_USERNAME}/${encodeURIComponent(repoName)}/readme`,
      {
        headers: buildGitHubHeaders('application/vnd.github.raw+json'),
        cache: 'no-store',
      },
    );

    if (res.status === 404) {
      readmeCache.set(repoName, {
        expiresAt: nowMs + README_CACHE_TTL_MS,
        content: null,
      });
      return { repo: repoName, content: null, available: false };
    }

    if (!res.ok) {
      return {
        repo: repoName,
        content: null,
        available: false,
        error: `GitHub API returned ${res.status}`,
      };
    }

    const rawText = await res.text();
    const trimmed = rawText.trim();
    const excerpt =
      trimmed.length > 2200
        ? `${trimmed.slice(0, 2200).trimEnd()}\n\n... (truncated — open repository on GitHub for full README)`
        : trimmed;

    readmeCache.set(repoName, {
      expiresAt: nowMs + README_CACHE_TTL_MS,
      content: excerpt,
    });

    return {
      repo: repoName,
      content: excerpt,
      available: excerpt.length > 0,
    };
  } catch {
    return {
      repo: repoName,
      content: null,
      available: false,
      error: 'Failed to load README from GitHub.',
    };
  }
}
