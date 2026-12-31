import { defineConfig } from 'astro/config';
import node from '@astrojs/node';

// Server-rendered: every request reads fresh data from Postgres (see docs/architecture.md).
export default defineConfig({
  output: 'server',
  adapter: node({ mode: 'standalone' }),
  server: { host: true, port: 4321 },
  // Forms are checked against the Origin header in src/middleware.ts, which also knows the public host behind the
  // tunnel (SITE_URL, X-Forwarded-Host); Astro's own check only sees the internal address there.
  security: { checkOrigin: false },
});
