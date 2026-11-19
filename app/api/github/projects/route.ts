import { type NextRequest, NextResponse } from 'next/server';

import {
  fetchGitHubProjects,
  fetchGitHubRepoReadme,
} from '@/lib/githubProjects';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const readmeRepo = request.nextUrl.searchParams.get('readme');
  if (readmeRepo) {
    const result = await fetchGitHubRepoReadme(readmeRepo);
    return NextResponse.json(result, {
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  const refresh = request.nextUrl.searchParams.get('refresh') === '1';
  const payload = await fetchGitHubProjects({ forceRefresh: refresh });

  return NextResponse.json(payload, {
    headers: { 'Cache-Control': 'no-store' },
  });
}
