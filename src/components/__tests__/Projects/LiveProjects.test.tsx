import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Project } from '@/data/projects';
import type { GitHubProjectsPayload } from '@/lib/githubProjects';

import LiveProjects from '../../Projects/LiveProjects';

const mockPayload: GitHubProjectsPayload = {
  source: 'github',
  rateLimited: false,
  errorMessage: null,
  syncedAt: new Date().toISOString(),
  user: {
    login: 'itsthemaverick',
    name: 'Yashraj Bhogade Patil',
    bio: 'Developing since 2018',
    avatarUrl: '/images/me.jpg',
    htmlUrl: 'https://github.com/itsthemaverick',
    publicRepos: 2,
    followers: 8,
    following: 1,
  },
  repos: [
    {
      id: 101,
      name: 'Building-a-Complete-Neural-Network-from-Scratch-in-C-',
      fullName:
        'itsthemaverick/Building-a-Complete-Neural-Network-from-Scratch-in-C-',
      displayTitle: 'Building a Complete Neural Network from Scratch in C',
      description:
        'Neural net implemented in C without external ML frameworks.',
      htmlUrl:
        'https://github.com/itsthemaverick/Building-a-Complete-Neural-Network-from-Scratch-in-C-',
      homepage: null,
      cloneUrl:
        'https://github.com/itsthemaverick/Building-a-Complete-Neural-Network-from-Scratch-in-C-.git',
      language: 'C',
      topics: ['neural-network', 'c'],
      stargazersCount: 4,
      forksCount: 1,
      watchersCount: 4,
      openIssuesCount: 0,
      sizeKb: 256,
      defaultBranch: 'main',
      license: 'MIT',
      createdAt: '2026-10-01T00:00:00Z',
      updatedAt: '2026-11-16T00:00:00Z',
      pushedAt: new Date().toISOString(),
      fork: false,
      archived: false,
      isActive: true,
    },
    {
      id: 102,
      name: 'Credit-Card-Fraud-Detection',
      fullName: 'itsthemaverick/Credit-Card-Fraud-Detection',
      displayTitle: 'Credit Card Fraud Detection',
      description: 'Random Forest vs Isolation Forest comparison.',
      htmlUrl: 'https://github.com/itsthemaverick/Credit-Card-Fraud-Detection',
      homepage: 'https://demo.example.com',
      cloneUrl:
        'https://github.com/itsthemaverick/Credit-Card-Fraud-Detection.git',
      language: 'Python',
      topics: ['machine-learning'],
      stargazersCount: 0,
      forksCount: 0,
      watchersCount: 0,
      openIssuesCount: 0,
      sizeKb: 120,
      defaultBranch: 'main',
      license: null,
      createdAt: '2026-01-12T00:00:00Z',
      updatedAt: '2026-01-12T00:00:00Z',
      pushedAt: '2026-01-12T00:00:00Z',
      fork: false,
      archived: false,
      isActive: false,
    },
  ],
  events: [
    {
      id: 'ev-1',
      type: 'PushEvent',
      label: 'Push',
      repoName: 'Building-a-Complete-Neural-Network-from-Scratch-in-C-',
      repoUrl:
        'https://github.com/itsthemaverick/Building-a-Complete-Neural-Network-from-Scratch-in-C-',
      createdAt: new Date().toISOString(),
      detail: '2 commits to main',
    },
  ],
  languages: [
    { language: 'C', count: 1, percentage: 50, color: '#555555' },
    { language: 'Python', count: 1, percentage: 50, color: '#3572A5' },
  ],
  stats: {
    publicRepos: 2,
    totalStars: 4,
    totalForks: 1,
    activeRepos: 1,
    originalRepos: 2,
  },
};

const orgProjects: Project[] = [
  {
    title: 'Project JHEP',
    subtitle: 'SprougHub Foundation',
    link: 'https://github.com/itsthemaverick',
    sourceWork: 'SprougHub Foundation',
    date: '2026-09-01',
    ongoing: true,
    desc: 'AI-powered Learning Management System.',
    tech: ['React', 'FastAPI'],
    status: 'shipped',
  },
];

describe('LiveProjects', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('renders live telemetry, repositories, language chips, and organization work', () => {
    render(
      <LiveProjects
        initialData={mockPayload}
        organizationProjects={orgProjects}
      />,
    );

    expect(screen.getByText('Live GitHub stream')).toBeInTheDocument();
    expect(screen.getByText('@itsthemaverick ↗')).toBeInTheDocument();
    expect(
      screen.getByRole('link', {
        name: /Building a Complete Neural Network from Scratch in C/,
      }),
    ).toBeInTheDocument();
    expect(screen.getByText('Credit Card Fraud Detection')).toBeInTheDocument();
    expect(screen.getByText('Project JHEP')).toBeInTheDocument();
    expect(screen.getByText('Live site ↗')).toHaveAttribute(
      'href',
      'https://demo.example.com',
    );
  });

  it('filters repositories by language and search query', () => {
    render(
      <LiveProjects
        initialData={mockPayload}
        organizationProjects={orgProjects}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Python/ }));
    expect(
      screen.queryByText(
        'Building a Complete Neural Network from Scratch in C',
      ),
    ).not.toBeInTheDocument();
    expect(screen.getByText('Credit Card Fraud Detection')).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: 'Clear language filter' }),
    );
    expect(
      screen.getByText('Building a Complete Neural Network from Scratch in C'),
    ).toBeInTheDocument();

    const search = screen.getByLabelText('Search repositories');
    fireEvent.change(search, { target: { value: 'Fraud' } });
    expect(
      screen.queryByText(
        'Building a Complete Neural Network from Scratch in C',
      ),
    ).not.toBeInTheDocument();
    expect(screen.getByText('Credit Card Fraud Detection')).toBeInTheDocument();
  });

  it('fetches live sync updates and README previews on demand', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('readme=')) {
        return new Response(
          JSON.stringify({
            repo: 'Credit-Card-Fraud-Detection',
            content: '# Fraud Detection README',
            available: true,
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          ...mockPayload,
          stats: { ...mockPayload.stats, totalStars: 9 },
        }),
        { status: 200 },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <LiveProjects
        initialData={mockPayload}
        organizationProjects={orgProjects}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Sync GitHub' }));
    await waitFor(() => {
      expect(screen.getByText('9')).toBeInTheDocument();
    });

    const inspectButtons = screen.getAllByRole('button', {
      name: 'Inspect README',
    });
    fireEvent.click(inspectButtons[1]);
    await waitFor(() => {
      expect(screen.getByText('# Fraud Detection README')).toBeInTheDocument();
    });
  });
});
