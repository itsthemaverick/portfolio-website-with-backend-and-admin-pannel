import type { Metadata } from 'next';

import LiveProjects from '@/components/Projects/LiveProjects';
import { SchemaGraph } from '@/components/Schema';
import PageWrapper from '@/components/Template/PageWrapper';
import { shipped } from '@/data/projects';
import {
  fetchGitHubProjects,
  getOrganizationProjects,
} from '@/lib/githubProjects';
import { createPageMetadata } from '@/lib/metadata';
import { collectionPageNode, sectionPageNodes } from '@/lib/schema';
import { AUTHOR_NAME } from '@/lib/utils';

export const dynamic = 'force-dynamic';

const PAGE_TITLE = 'Projects';

const PROJECTS_DESCRIPTION = `Live GitHub repositories and selected work from ${AUTHOR_NAME} — ${shipped
  .slice(0, 3)
  .map((project) => project.title)
  .join(', ')} — synced dynamically from GitHub.`;

export const metadata: Metadata = createPageMetadata({
  title: PAGE_TITLE,
  description: PROJECTS_DESCRIPTION,
  path: '/projects/',
});

export default async function ProjectsPage() {
  const initialData = await fetchGitHubProjects();
  const organizationProjects = getOrganizationProjects();

  return (
    <PageWrapper>
      <SchemaGraph
        nodes={sectionPageNodes(
          collectionPageNode,
          '/projects/',
          PAGE_TITLE,
          PROJECTS_DESCRIPTION,
        )}
      />
      <div className="projects-page">
        <header className="projects-header">
          <h1 className="page-title">{PAGE_TITLE}</h1>
          <p className="page-subtitle">
            Live public repositories synced from GitHub alongside team,
            research, and event work.
          </p>
        </header>

        <LiveProjects
          initialData={initialData}
          organizationProjects={organizationProjects}
        />
      </div>
    </PageWrapper>
  );
}
