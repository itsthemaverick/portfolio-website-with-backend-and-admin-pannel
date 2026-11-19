import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  buildFallbackPayload,
  computeLanguageStats,
  fetchGitHubProjects,
  fetchGitHubRepoReadme,
  humanizeRepoName,
  normalizeGitHubRepos,
  resetGitHubProjectsCache,
} from '../githubProjects';

describe('githubProjects utilities', () => {
  beforeEach(() => {
    resetGitHubProjectsCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('humanizes hyphenated and underscored repository names cleanly', () => {
    expect(
      humanizeRepoName('Building-a-Complete-Neural-Network-from-Scratch-in-C-'),
    ).toBe('Building a Complete Neural Network from Scratch in C');
    expect(humanizeRepoName('Signal_to_Strategy')).toBe('Signal to Strategy');
  });

  it('normalizes GitHub API repos and computes language distribution', () => {
    const now = Date.parse('2026-11-19T00:00:00Z');
    const repos = normalizeGitHubRepos(
      [
        {
          id: 1,
          name: 'Neural-Net',
          full_name: 'itsthemaverick/Neural-Net',
          description: 'Neural net in C',
          html_url: 'https://github.com/itsthemaverick/Neural-Net',
          homepage: 'neural.example.com',
          clone_url: 'https://github.com/itsthemaverick/Neural-Net.git',
          language: 'C',
          topics: ['c', 'ml'],
          stargazers_count: 5,
          forks_count: 2,
          open_issues_count: 1,
          size: 400,
          default_branch: 'main',
          license: { spdx_id: 'MIT' },
          created_at: '2026-10-01T00:00:00Z',
          updated_at: '2026-11-15T00:00:00Z',
          pushed_at: '2026-11-15T00:00:00Z',
          fork: false,
          archived: false,
        },
        {
          id: 2,
          name: 'Old-Repo',
          full_name: 'itsthemaverick/Old-Repo',
          description: null,
          html_url: 'https://github.com/itsthemaverick/Old-Repo',
          homepage: null,
          clone_url: 'https://github.com/itsthemaverick/Old-Repo.git',
          language: 'Python',
          topics: [],
          stargazers_count: 1,
          forks_count: 0,
          open_issues_count: 0,
          size: 50,
          default_branch: 'main',
          license: { spdx_id: 'NOASSERTION' },
          created_at: '2025-01-01T00:00:00Z',
          updated_at: '2025-05-01T00:00:00Z',
          pushed_at: '2025-05-01T00:00:00Z',
          fork: false,
          archived: false,
        },
      ],
      now,
    );

    expect(repos).toHaveLength(2);
    expect(repos[0].isActive).toBe(true);
    expect(repos[0].homepage).toBe('https://neural.example.com/');
    expect(repos[0].license).toBe('MIT');
    expect(repos[1].isActive).toBe(false);
    expect(repos[1].license).toBeNull();

    const langs = computeLanguageStats(repos);
    expect(langs).toHaveLength(2);
    expect(langs[0].percentage).toBe(50);
  });

  it('fetches live GitHub user, repos, and activity events and caches subsequent reads', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/users/itsthemaverick')) {
        return new Response(
          JSON.stringify({
            login: 'itsthemaverick',
            name: 'Yashraj Bhogade Patil',
            bio: 'Developing since 2018',
            avatar_url: 'https://avatars.githubusercontent.com/u/1?v=4',
            html_url: 'https://github.com/itsthemaverick',
            public_repos: 1,
            followers: 8,
            following: 2,
          }),
          { status: 200 },
        );
      }
      if (url.includes('/repos?')) {
        return new Response(
          JSON.stringify([
            {
              id: 42,
              name: 'Portfolio',
              full_name: 'itsthemaverick/Portfolio',
              description: 'Personal portfolio',
              html_url: 'https://github.com/itsthemaverick/Portfolio',
              homepage: '',
              clone_url: 'https://github.com/itsthemaverick/Portfolio.git',
              language: 'TypeScript',
              topics: ['nextjs'],
              stargazers_count: 3,
              forks_count: 1,
              open_issues_count: 0,
              size: 1200,
              default_branch: 'main',
              license: { spdx_id: 'MIT' },
              created_at: '2026-10-01T00:00:00Z',
              updated_at: '2026-11-18T00:00:00Z',
              pushed_at: new Date().toISOString(),
              fork: false,
              archived: false,
            },
          ]),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify([
          {
            id: 'evt-1',
            type: 'PushEvent',
            repo: { name: 'itsthemaverick/Portfolio' },
            created_at: new Date().toISOString(),
            payload: { size: 2, ref: 'refs/heads/main' },
          },
        ]),
        { status: 200 },
      );
    });

    vi.stubGlobal('fetch', fetchMock);

    const first = await fetchGitHubProjects();
    expect(first.source).toBe('github');
    expect(first.repos).toHaveLength(1);
    expect(first.stats.totalStars).toBe(3);
    expect(first.events[0].detail).toBe('2 commits to main');

    const second = await fetchGitHubProjects();
    expect(second.source).toBe('cache');
    expect(fetchMock).toHaveBeenCalledTimes(3);

    const forced = await fetchGitHubProjects({ forceRefresh: true });
    expect(forced.source).toBe('github');
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it('falls back cleanly when GitHub API hits a rate limit', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('Rate limit exceeded', { status: 403 })),
    );

    const payload = await fetchGitHubProjects();
    expect(payload.source).toBe('fallback');
    expect(payload.rateLimited).toBe(true);
    expect(payload.repos.length).toBeGreaterThan(0);
  });

  it('builds valid fallback payload from curated repository entries', () => {
    const fallback = buildFallbackPayload();
    expect(fallback.source).toBe('fallback');
    expect(fallback.repos.length).toBeGreaterThan(0);
    expect(fallback.languages.length).toBeGreaterThan(0);
  });

  it('validates repo name and fetches README content safely', async () => {
    const bad = await fetchGitHubRepoReadme('../etc/passwd');
    expect(bad.available).toBe(false);
    expect(bad.error).toMatch(/Invalid/);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('# Hello Portfolio', { status: 200 })),
    );

    const good = await fetchGitHubRepoReadme('Portfolio');
    expect(good.available).toBe(true);
    expect(good.content).toContain('# Hello Portfolio');
  });
});
