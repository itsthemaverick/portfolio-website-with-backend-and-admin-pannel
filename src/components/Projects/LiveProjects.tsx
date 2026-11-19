'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

import type { Project } from '@/data/projects';
import usePrefersReducedMotion from '@/hooks/usePrefersReducedMotion';
import type {
  GitHubProjectsPayload,
  LiveGitHubRepo,
} from '@/lib/githubProjects';
import { smartQuotes } from '@/lib/typography';
import { formatMonthYear } from '@/lib/utils';

import Entry from './Entry';

interface LiveProjectsProps {
  initialData: GitHubProjectsPayload;
  organizationProjects: Project[];
}

type ScopeFilter = 'all' | 'active' | 'starred' | 'documented';
type SortKey = 'pushed' | 'stars' | 'created' | 'size' | 'name';

const AUTO_SYNC_INTERVAL_MS = 60_000;

function formatRelativeTime(isoDate: string, nowMs: number): string {
  const targetMs = Date.parse(isoDate);
  if (Number.isNaN(targetMs)) return isoDate;
  const diffSec = Math.max(0, Math.floor((nowMs - targetMs) / 1000));

  if (diffSec < 45) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 30) return `${diffDays}d ago`;
  const diffMonths = Math.floor(diffDays / 30);
  if (diffMonths < 12) return `${diffMonths}mo ago`;
  const diffYears = Math.floor(diffMonths / 12);
  return `${diffYears}y ago`;
}

function formatSizeKb(sizeKb: number): string {
  if (sizeKb <= 0) return '—';
  if (sizeKb < 1024) return `${sizeKb} KB`;
  return `${(sizeKb / 1024).toFixed(1)} MB`;
}

function sourceLabel(payload: GitHubProjectsPayload): string {
  if (payload.source === 'fallback') return 'Curated fallback';
  if (payload.source === 'cache') return 'Cached GitHub sync';
  return 'Live GitHub stream';
}

export default function LiveProjects({
  initialData,
  organizationProjects,
}: LiveProjectsProps) {
  const prefersReducedMotion = usePrefersReducedMotion();

  const [payload, setPayload] = useState<GitHubProjectsPayload>(initialData);
  const [syncing, setSyncing] = useState(false);
  const [autoSync, setAutoSync] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [activityExpanded, setActivityExpanded] = useState(true);

  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<ScopeFilter>('all');
  const [selectedLanguage, setSelectedLanguage] = useState<string>('all');
  const [sortBy, setSortBy] = useState<SortKey>('pushed');

  const [copiedRepoId, setCopiedRepoId] = useState<number | null>(null);
  const [expandedReadmeRepo, setExpandedReadmeRepo] = useState<string | null>(
    null,
  );
  const [readmeMap, setReadmeMap] = useState<
    Record<
      string,
      {
        loading: boolean;
        content: string | null;
        available: boolean;
        error?: string;
      }
    >
  >({});

  // Tick every 30s so relative sync/push times stay current on screen.
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const syncFromGitHub = useCallback(async (forceRefresh = true) => {
    setSyncing(true);
    try {
      const res = await fetch(
        `/api/github/projects/${forceRefresh ? '?refresh=1' : ''}`,
        { cache: 'no-store' },
      );
      if (!res.ok) {
        throw new Error(`Sync failed (${res.status})`);
      }
      const next = (await res.json()) as GitHubProjectsPayload;
      setPayload(next);
      setNowMs(Date.now());
    } catch {
      setPayload((prev) => ({
        ...prev,
        errorMessage: 'Unable to reach sync endpoint; keeping current view.',
      }));
    } finally {
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    if (!autoSync) return;
    const timer = setInterval(() => {
      void syncFromGitHub(true);
    }, AUTO_SYNC_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [autoSync, syncFromGitHub]);

  const handleCopyCloneUrl = useCallback(async (repo: LiveGitHubRepo) => {
    try {
      await navigator.clipboard.writeText(repo.cloneUrl);
      setCopiedRepoId(repo.id);
      setTimeout(() => {
        setCopiedRepoId((current) => (current === repo.id ? null : current));
      }, 2000);
    } catch {
      // Clipboard unavailable in restricted browser context; ignore cleanly.
    }
  }, []);

  const handleToggleReadme = useCallback(
    async (repoName: string) => {
      if (expandedReadmeRepo === repoName) {
        setExpandedReadmeRepo(null);
        return;
      }
      setExpandedReadmeRepo(repoName);

      if (readmeMap[repoName]) return;

      setReadmeMap((prev) => ({
        ...prev,
        [repoName]: { loading: true, content: null, available: false },
      }));

      try {
        const res = await fetch(
          `/api/github/projects/?readme=${encodeURIComponent(repoName)}`,
          { cache: 'no-store' },
        );
        const data = (await res.json()) as {
          content: string | null;
          available: boolean;
          error?: string;
        };
        setReadmeMap((prev) => ({
          ...prev,
          [repoName]: {
            loading: false,
            content: data.content,
            available: data.available,
            error: data.error,
          },
        }));
      } catch {
        setReadmeMap((prev) => ({
          ...prev,
          [repoName]: {
            loading: false,
            content: null,
            available: false,
            error: 'Could not load README.',
          },
        }));
      }
    },
    [expandedReadmeRepo, readmeMap],
  );

  const scopeCounts = useMemo(() => {
    const repos = payload.repos;
    return {
      all: repos.length,
      active: repos.filter((r) => r.isActive).length,
      starred: repos.filter((r) => r.stargazersCount > 0).length,
      documented: repos.filter((r) => Boolean(r.description)).length,
    };
  }, [payload.repos]);

  const filteredRepos = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();

    const matched = payload.repos.filter((repo) => {
      if (scope === 'active' && !repo.isActive) return false;
      if (scope === 'starred' && repo.stargazersCount === 0) return false;
      if (scope === 'documented' && !repo.description) return false;

      if (selectedLanguage !== 'all' && repo.language !== selectedLanguage) {
        return false;
      }

      if (normalizedQuery) {
        const haystack = [
          repo.name,
          repo.displayTitle,
          repo.description ?? '',
          repo.language ?? '',
          ...repo.topics,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(normalizedQuery)) return false;
      }

      return true;
    });

    return [...matched].sort((a, b) => {
      switch (sortBy) {
        case 'stars':
          return (
            b.stargazersCount - a.stargazersCount ||
            Date.parse(b.pushedAt) - Date.parse(a.pushedAt)
          );
        case 'created':
          return Date.parse(b.createdAt) - Date.parse(a.createdAt);
        case 'size':
          return (
            b.sizeKb - a.sizeKb ||
            Date.parse(b.pushedAt) - Date.parse(a.pushedAt)
          );
        case 'name':
          return a.displayTitle.localeCompare(b.displayTitle);
        default:
          return Date.parse(b.pushedAt) - Date.parse(a.pushedAt);
      }
    });
  }, [payload.repos, query, scope, selectedLanguage, sortBy]);

  const resetFilters = () => {
    setQuery('');
    setScope('all');
    setSelectedLanguage('all');
    setSortBy('pushed');
  };

  return (
    <div className="gh-projects-shell">
      {/* Live GitHub Status & Sync Bar */}
      <section
        className="gh-live-bar"
        aria-label="GitHub synchronization status"
      >
        <div className="gh-live-status">
          <span
            className={
              payload.source === 'fallback' || prefersReducedMotion
                ? 'gh-pulse-dot gh-pulse-dot--static'
                : 'gh-pulse-dot'
            }
            data-live={payload.source !== 'fallback'}
            aria-hidden="true"
          />
          <span className="gh-live-label">{sourceLabel(payload)}</span>
          <span className="gh-live-sep" aria-hidden="true">
            ·
          </span>
          <a
            href={payload.user.htmlUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="gh-profile-link"
          >
            @{payload.user.login} ↗
          </a>
          <span className="gh-live-sep" aria-hidden="true">
            ·
          </span>
          <span className="gh-sync-time">
            Synced {formatRelativeTime(payload.syncedAt, nowMs)}
          </span>
        </div>

        <div className="gh-live-actions">
          <button
            type="button"
            className={`gh-toggle-btn ${autoSync ? 'is-active' : ''}`}
            aria-pressed={autoSync}
            onClick={() => setAutoSync((prev) => !prev)}
          >
            Auto-sync {autoSync ? 'on (60s)' : 'off'}
          </button>
          <button
            type="button"
            className="button button-secondary button-compact gh-sync-btn"
            onClick={() => void syncFromGitHub(true)}
            disabled={syncing}
          >
            {syncing ? 'Syncing…' : 'Sync GitHub'}
          </button>
        </div>
      </section>

      {payload.errorMessage && (
        <p className="gh-notice" role="status">
          {payload.errorMessage}
        </p>
      )}

      {/* Telemetry Summary Readings */}
      <section
        className="gh-metrics-grid"
        aria-label="GitHub repository metrics"
      >
        <div className="gh-metric-card">
          <span className="gh-metric-label">Public repositories</span>
          <strong className="gh-metric-value">
            {payload.stats.publicRepos}
          </strong>
        </div>
        <div className="gh-metric-card">
          <span className="gh-metric-label">Active (last 60d)</span>
          <strong className="gh-metric-value gh-metric-value--signal">
            {payload.stats.activeRepos}
          </strong>
        </div>
        <div className="gh-metric-card">
          <span className="gh-metric-label">Total stars</span>
          <strong className="gh-metric-value">
            {payload.stats.totalStars}
          </strong>
        </div>
        <div className="gh-metric-card">
          <span className="gh-metric-label">Followers</span>
          <strong className="gh-metric-value">{payload.user.followers}</strong>
        </div>
      </section>

      {/* Language Stack Breakdown */}
      {payload.languages.length > 0 && (
        <section
          className="gh-languages-panel"
          aria-labelledby="gh-languages-heading"
        >
          <div className="gh-panel-head">
            <h2 id="gh-languages-heading" className="gh-panel-title">
              Language distribution
            </h2>
            {selectedLanguage !== 'all' && (
              <button
                type="button"
                className="gh-inline-reset"
                onClick={() => setSelectedLanguage('all')}
              >
                Clear language filter
              </button>
            )}
          </div>

          <div
            className="gh-lang-bar"
            role="img"
            aria-label="Repository share by primary language"
          >
            {payload.languages.map((lang) => (
              <span
                key={lang.language}
                className="gh-lang-segment"
                style={{
                  width: `${Math.max(lang.percentage, 2)}%`,
                  backgroundColor: lang.color,
                }}
                title={`${lang.language}: ${lang.count} repos (${lang.percentage}%)`}
              />
            ))}
          </div>

          <div className="gh-lang-filters">
            <button
              type="button"
              className={`gh-lang-chip ${selectedLanguage === 'all' ? 'is-active' : ''}`}
              onClick={() => setSelectedLanguage('all')}
            >
              All ({payload.repos.length})
            </button>
            {payload.languages.map((lang) => (
              <button
                key={lang.language}
                type="button"
                className={`gh-lang-chip ${selectedLanguage === lang.language ? 'is-active' : ''}`}
                onClick={() =>
                  setSelectedLanguage((prev) =>
                    prev === lang.language ? 'all' : lang.language,
                  )
                }
              >
                <span
                  className="gh-lang-dot"
                  style={{ backgroundColor: lang.color }}
                  aria-hidden="true"
                />
                <span>{lang.language}</span>
                <span className="gh-lang-count">{lang.count}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Recent GitHub Activity Pulse */}
      {payload.events.length > 0 && (
        <section
          className="gh-activity-panel"
          aria-labelledby="gh-activity-heading"
        >
          <div className="gh-panel-head">
            <h2 id="gh-activity-heading" className="gh-panel-title">
              Recent GitHub activity
            </h2>
            <button
              type="button"
              className="gh-inline-reset"
              aria-expanded={activityExpanded}
              onClick={() => setActivityExpanded((prev) => !prev)}
            >
              {activityExpanded ? 'Hide pulse' : 'Show pulse'}
            </button>
          </div>

          {activityExpanded && (
            <ol className="gh-activity-list">
              {payload.events.slice(0, 5).map((event) => (
                <li key={event.id} className="gh-activity-item">
                  <span className="gh-activity-badge">{event.label}</span>
                  <a
                    href={event.repoUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="gh-activity-repo"
                  >
                    {event.repoName}
                  </a>
                  {event.detail && (
                    <span className="gh-activity-detail">{event.detail}</span>
                  )}
                  <span className="gh-activity-time">
                    {formatRelativeTime(event.createdAt, nowMs)}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>
      )}

      {/* Live Repository Register */}
      <section
        className="projects-group"
        aria-labelledby="projects-repositories"
      >
        <div className="section-header">
          <h2 id="projects-repositories" className="section-heading">
            GitHub repositories
          </h2>
          <p className="section-header-meta">
            {filteredRepos.length} of {payload.repos.length}{' '}
            {payload.repos.length === 1 ? 'repository' : 'repositories'}
          </p>
        </div>

        {/* Interactive Search, Scope & Sort Controls */}
        <div className="gh-controls">
          <div className="gh-search-wrap">
            <label htmlFor="gh-repo-search" className="sr-only">
              Search repositories
            </label>
            <input
              id="gh-repo-search"
              type="search"
              className="gh-search-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter by repository name, language, or topic…"
            />
          </div>

          <div className="gh-scope-sort">
            <div
              className="gh-scope-tabs"
              role="group"
              aria-label="Filter scope"
            >
              {(
                [
                  ['all', `All (${scopeCounts.all})`],
                  ['active', `Active (${scopeCounts.active})`],
                  ['starred', `Starred (${scopeCounts.starred})`],
                  ['documented', `Documented (${scopeCounts.documented})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`gh-scope-btn ${scope === key ? 'is-active' : ''}`}
                  aria-pressed={scope === key}
                  onClick={() => setScope(key)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="gh-sort-wrap">
              <label htmlFor="gh-repo-sort" className="gh-sort-label">
                Sort
              </label>
              <select
                id="gh-repo-sort"
                className="gh-sort-select"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortKey)}
              >
                <option value="pushed">Recently pushed</option>
                <option value="stars">Most starred</option>
                <option value="created">Newest created</option>
                <option value="size">Largest codebase</option>
                <option value="name">Name (A–Z)</option>
              </select>
            </div>
          </div>
        </div>

        {filteredRepos.length === 0 ? (
          <div className="gh-empty-state">
            <p>No repositories match the active filters.</p>
            <button
              type="button"
              className="button button-secondary button-compact"
              onClick={resetFilters}
            >
              Reset filters
            </button>
          </div>
        ) : (
          <ol className="projects-register gh-repo-register">
            {filteredRepos.map((repo) => {
              const readmeState = readmeMap[repo.name];
              const isReadmeOpen = expandedReadmeRepo === repo.name;
              const displayTitle = smartQuotes(repo.displayTitle);

              return (
                <li
                  key={repo.id}
                  className={
                    prefersReducedMotion
                      ? 'gh-repo-item'
                      : 'gh-repo-item is-animated'
                  }
                >
                  <article
                    className={`project-entry gh-repo-entry ${
                      repo.isActive ? 'project-entry--live' : ''
                    }`}
                  >
                    <div className="project-entry-meta">
                      <span className="project-dates">
                        <time dateTime={repo.createdAt}>
                          {formatMonthYear(repo.createdAt)}
                        </time>
                        <span className="daterange-sep" aria-hidden="true">
                          –
                        </span>
                        <span className="sr-only"> to </span>
                        {repo.isActive ? (
                          <span className="daterange-present">Active</span>
                        ) : (
                          <time dateTime={repo.pushedAt}>
                            {formatMonthYear(repo.pushedAt)}
                          </time>
                        )}
                      </span>

                      {repo.language && (
                        <span className="gh-gutter-lang">
                          <span
                            className="gh-lang-dot"
                            style={{
                              backgroundColor:
                                payload.languages.find(
                                  (l) => l.language === repo.language,
                                )?.color ?? '#74747c',
                            }}
                            aria-hidden="true"
                          />
                          <span>{repo.language}</span>
                        </span>
                      )}

                      <span className="gh-gutter-meta">
                        {formatSizeKb(repo.sizeKb)}
                        {repo.license ? ` · ${repo.license}` : ''}
                      </span>
                    </div>

                    <div className="project-entry-body">
                      <h3 className="project-entry-title gh-repo-title">
                        <a
                          href={repo.htmlUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="gh-repo-link"
                        >
                          {displayTitle}
                          <span
                            className="project-entry-external"
                            aria-hidden="true"
                          >
                            ↗
                          </span>
                          <span className="sr-only"> (opens in a new tab)</span>
                        </a>
                      </h3>

                      <p className="gh-repo-slug">
                        <span>{repo.fullName}</span>
                        <span aria-hidden="true"> · </span>
                        <span>
                          pushed {formatRelativeTime(repo.pushedAt, nowMs)}
                        </span>
                        {repo.fork && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span>Fork</span>
                          </>
                        )}
                        {repo.archived && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span>Archived</span>
                          </>
                        )}
                      </p>

                      {repo.description ? (
                        <p className="project-entry-desc">
                          {smartQuotes(repo.description)}
                        </p>
                      ) : (
                        <p className="project-entry-desc gh-repo-desc--empty">
                          Public repository under @{payload.user.login}; no
                          summary written on GitHub yet.
                        </p>
                      )}

                      <div className="gh-repo-stats-row">
                        <span className="gh-repo-stat">
                          Stars: <strong>{repo.stargazersCount}</strong>
                        </span>
                        <span className="gh-repo-stat">
                          Forks: <strong>{repo.forksCount}</strong>
                        </span>
                        <span className="gh-repo-stat">
                          Issues: <strong>{repo.openIssuesCount}</strong>
                        </span>
                        <span className="gh-repo-stat">
                          Branch: <strong>{repo.defaultBranch}</strong>
                        </span>
                      </div>

                      {repo.topics.length > 0 && (
                        <div className="project-entry-tech">
                          {repo.topics.map((topic) => (
                            <button
                              key={topic}
                              type="button"
                              className="tech-tag gh-topic-btn"
                              onClick={() => setQuery(topic)}
                              title={`Filter repositories by "${topic}"`}
                            >
                              {topic}
                            </button>
                          ))}
                        </div>
                      )}

                      <div className="gh-repo-actions">
                        {repo.homepage && (
                          <a
                            href={repo.homepage}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="gh-action-link"
                          >
                            Live site ↗
                          </a>
                        )}
                        <button
                          type="button"
                          className="gh-action-btn"
                          onClick={() => void handleToggleReadme(repo.name)}
                          aria-expanded={isReadmeOpen}
                        >
                          {isReadmeOpen ? 'Hide README' : 'Inspect README'}
                        </button>
                        <button
                          type="button"
                          className="gh-action-btn"
                          onClick={() => void handleCopyCloneUrl(repo)}
                        >
                          {copiedRepoId === repo.id
                            ? 'Copied clone URL ✓'
                            : 'Copy git clone'}
                        </button>
                      </div>

                      {isReadmeOpen && (
                        <div className="gh-readme-drawer">
                          {readmeState?.loading ? (
                            <p className="gh-readme-status">
                              Fetching README.md from GitHub…
                            </p>
                          ) : readmeState?.available && readmeState.content ? (
                            <>
                              <div className="gh-readme-head">
                                <span>README.md snapshot</span>
                                <a
                                  href={`${repo.htmlUrl}#readme`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  Open on GitHub ↗
                                </a>
                              </div>
                              <pre className="gh-readme-content">
                                {readmeState.content}
                              </pre>
                            </>
                          ) : (
                            <p className="gh-readme-status">
                              {readmeState?.error ??
                                'No README.md file found in this repository.'}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  </article>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {/* Organization & Event Work (non-personal-repo highlights) */}
      {organizationProjects.length > 0 && (
        <section
          className="projects-group"
          aria-labelledby="projects-organization"
        >
          <div className="section-header">
            <h2 id="projects-organization" className="section-heading">
              Organization &amp; event work
            </h2>
            <p className="section-header-meta">
              {organizationProjects.length}{' '}
              {organizationProjects.length === 1 ? 'project' : 'projects'}
            </p>
          </div>
          <p className="projects-group-note">
            Leadership, team platforms, and client work built outside public
            personal repositories.
          </p>
          <ol className="projects-register">
            {organizationProjects.map((project) => (
              <li key={project.title}>
                <Entry data={project} />
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
