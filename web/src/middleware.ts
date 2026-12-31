// Guards the internal area. Public pages only read the session cookie to show the header icon; they never set one.
import { defineMiddleware } from 'astro:middleware';
import { COOKIE, sessionMember } from './lib/intern/auth';

const OPEN = ['/intern/anmelden', '/intern/einladung/']; // reachable without a session

// Forms are only accepted from our own pages: the Origin header has to name this host (CSRF).
function sameOrigin(request: Request) {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  let host: string;
  try {
    host = new URL(origin).host;
  } catch {
    return false;
  }
  const allowed = [request.headers.get('x-forwarded-host'), request.headers.get('host')];
  if (process.env.SITE_URL) allowed.push(new URL(process.env.SITE_URL).host);
  return allowed.includes(host);
}

export const onRequest = defineMiddleware(async (context, next) => {
  const { cookies, request, url, locals } = context;
  const intern = url.pathname === '/intern' || url.pathname.startsWith('/intern/');
  if (request.method !== 'GET' && request.method !== 'HEAD' && !sameOrigin(request)) {
    return new Response('Formulare werden nur von dieser Website angenommen.', { status: 403 });
  }
  if (cookies.has(COOKIE)) locals.member = await sessionMember(cookies);
  if (intern && !locals.member && !OPEN.some((p) => url.pathname.startsWith(p))) {
    return context.redirect('/intern/anmelden', 303);
  }
  const response = await next();
  if (intern) {
    // personal pages: never cached, not indexed, no referrer to other sites
    response.headers.set('Cache-Control', 'no-store');
    response.headers.set('X-Robots-Tag', 'noindex');
    // also keeps the token of a one-time link from other sites. Not "no-referrer": browsers then send
    // "Origin: null" with forms, which the check above refuses.
    response.headers.set('Referrer-Policy', 'same-origin');
  }
  return response;
});
