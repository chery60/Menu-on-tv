import type { NextConfig } from 'next';

const SECURITY_HEADERS = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
];

/** Pages whose address is a key (a table's QR, a guest's order, a kitchen display, a kiosk): it never leaks in a referrer or a search result. */
const SECRET_LINK_PAGES = ['/t/:path*', '/o/:path*', '/k/:path*', '/kiosk/:path*'];
const SECRET_LINK_HEADERS = [
  { key: 'Referrer-Policy', value: 'no-referrer' },
  { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
];

/** A service worker must never be cached, or phones and TVs would keep an old one. */
const SERVICE_WORKER_HEADERS = [
  { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
  { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
  { key: 'Content-Security-Policy', value: "default-src 'self'; script-src 'self'" },
];

const nextConfig: NextConfig = {
  // A second build folder lets an isolated dev server or build run beside the usual one (docs: building.md).
  distDir: process.env.NEXT_DIST_DIR || '.next',
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  // The dev server's log keeps out what opens a screen, an order or an account. Links and pairing codes ride in these
  // addresses. A Server Function's line prints its arguments: a form's last answer (a new TV link, a sign-in code) and what was typed.
  logging: {
    serverFunctions: false,
    incomingRequests: { ignore: [/^\/(api\/)?(s|t|o|k|kitchen|kiosk|pairing)\//, /[?&]code=|code%3D/i] },
  },
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
  // The tracker's document pages read these Markdown files at request time, and a fresh tracker store
  // (a new database on Netlify) starts from the roadmap committed in data/tracker.json.
  outputFileTracingIncludes: {
    '/tracker': ['./data/tracker.json'],
    '/tracker/**': ['./data/tracker.json'],
    '/api/tracker/**': ['./data/tracker.json'],
    '/tracker/docs/*': ['./PRODUCT.md', './DESIGN.md', './docs/**/*.md', './.claude/prds/*.md'],
  },
  // Local owner data never ships inside a deploy, even one built from a laptop; on Netlify it lives in Postgres and Blobs.
  outputFileTracingExcludes: {
    '/**': ['./data/accounts.json', './data/menus.json', './data/screens.json', './data/promos.json', './data/ordering.json', './data/orders.json', './data/stock.json', './data/stock-levels.json', './data/shifts.json', './data/counter.json', './data/plays.json', './data/waitlist.json', './data/workspace.json', './data/photos/**', './data/*.tmp'],
  },
  async headers() {
    return [
      { source: '/:path*', headers: SECURITY_HEADERS },
      // After the rule for every page: the last header with the same key wins.
      ...SECRET_LINK_PAGES.map((source) => ({ source, headers: SECRET_LINK_HEADERS })),
      { source: '/sw.js', headers: SERVICE_WORKER_HEADERS },
      { source: '/order-sw.js', headers: SERVICE_WORKER_HEADERS },
      { source: '/counter-sw.js', headers: SERVICE_WORKER_HEADERS },
      {
        // llms.txt discovery for agents, plus content negotiation for the Markdown copy.
        source: '/',
        headers: [
          { key: 'Link', value: '</llms.txt>; rel="describedby"; type="text/markdown", </index.md>; rel="alternate"; type="text/markdown"' },
          { key: 'Vary', value: 'Accept' },
        ],
      },
    ];
  },
};

export default nextConfig;
