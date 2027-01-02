import { NextResponse, type NextRequest } from 'next/server';
import { markdownPathFor } from '@/config/site';
import { SESSION_COOKIE } from '@/features/accounts/cookie';
import { COUNTER_COOKIE } from '@/features/counter/cookie';
import { teamAccess } from '@/lib/team-access';

const TRACKER_REALM = 'MenuOnTV team';

/** The internal roadmap, behind one team password. */
function isTrackerPath(pathname: string): boolean {
  return pathname === '/tracker' || pathname.startsWith('/tracker/') || pathname.startsWith('/api/tracker');
}

/** The owner app. Without a session's or a shared counter's cookie, go straight to sign-in; pages and actions still check who it is. */
function isOwnerAppPath(pathname: string): boolean {
  return pathname === '/studio' || pathname.startsWith('/studio/');
}

function prefersMarkdown(request: NextRequest): boolean {
  const accept = request.headers.get('accept') ?? '';
  return accept.includes('text/markdown') && !accept.includes('text/html');
}

function guardTracker(request: NextRequest): NextResponse {
  const access = teamAccess(request.headers.get('authorization'));
  if (access === 'locked') return new NextResponse('This page is locked. Set TRACKER_PASSWORD to open it.', { status: 503 });

  if (access === 'refused') {
    return new NextResponse('Sign in with the team password to open this page.', {
      status: 401,
      headers: { 'WWW-Authenticate': `Basic realm="${TRACKER_REALM}", charset="UTF-8"` },
    });
  }

  const response = NextResponse.next();
  response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  return response;
}

export function proxy(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl;

  const markdownPath = markdownPathFor(pathname);
  if (markdownPath && prefersMarkdown(request)) {
    return NextResponse.rewrite(new URL(markdownPath, request.url));
  }

  if (isTrackerPath(pathname)) {
    return guardTracker(request);
  }

  if (isOwnerAppPath(pathname) && !request.cookies.has(SESSION_COOKIE) && !request.cookies.has(COUNTER_COOKIE)) {
    const signIn = new URL('/sign-in', request.url);
    signIn.searchParams.set('next', `${pathname}${request.nextUrl.search}`);
    return NextResponse.redirect(signIn);
  }

  return NextResponse.next();
}

export const config = {
  // Static strings only: Next reads the matcher at build time. Keep in step with siteConfig.pages.
  matcher: ['/', '/how-it-works', '/pricing', '/demo', '/how-to-show-menu-on-tv', '/free-digital-menu-board', '/digital-menu-board-for-cafes', '/digital-menu-board-vs-printed-menu', '/tracker', '/tracker/:path*', '/api/tracker/:path*', '/studio', '/studio/:path*'],
};
