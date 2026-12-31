// Login for the internal area: user name and password, sessions in the database, one-time links to set a password.
// No mail is sent: a coach or admin creates a link and passes it on himself.
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { AstroCookies } from 'astro';
import { q } from '../db';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number, opts: object) => Promise<Buffer>;
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };

export const COOKIE = 'warriors_intern';
export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 200;
const SESSION_DAYS = 180; // "you stay signed in"
export const LINK_DAYS = 7;

export type Role = 'spieler' | 'trainer' | 'admin';
export interface Member {
  id: number;
  team_id: number;
  username: string;
  first_name: string;
  last_name: string;
  jersey_number: number | null;
  role: Role;
  show_name: boolean;
  show_photo: boolean;
  show_stats: boolean;
}
const MEMBER_COLS = 'm.id, m.team_id, m.username, m.first_name, m.last_name, m.jersey_number, m.role, m.show_name, m.show_photo, m.show_stats';

export const isCoach = (m: Pick<Member, 'role'> | undefined | null) => m?.role === 'trainer' || m?.role === 'admin';
export const isAdmin = (m: Pick<Member, 'role'> | undefined | null) => m?.role === 'admin';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
export const newToken = () => randomBytes(32).toString('hex');

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const hash = await scrypt(password.normalize('NFKC'), salt, 64, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

async function verifyPassword(password: string, stored: string | null) {
  // Always run scrypt, also for unknown users, so the answer time does not tell whether a name exists.
  const parts = (stored ?? `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${Buffer.alloc(16).toString('base64')}$${Buffer.alloc(64).toString('base64')}`).split('$');
  const [, N, r, p, salt, hash] = parts;
  const want = Buffer.from(hash, 'base64');
  const got = await scrypt(password.normalize('NFKC'), Buffer.from(salt, 'base64'), want.length, { N: Number(N), r: Number(r), p: Number(p), maxmem: SCRYPT.maxmem });
  return timingSafeEqual(got, want) && stored !== null;
}

// Brute force brake, in memory (one web process): five wrong passwords per name within 15 minutes.
const fails = new Map<string, { n: number; until: number }>();
const WINDOW = 15 * 60_000;
// Per address the limit is higher: behind a proxy many people can share one address, and five typos of one
// person must not lock out the whole team.
const blocked = (key: string) => {
  const f = fails.get(key);
  if (f && f.until < Date.now()) fails.delete(key);
  return (fails.get(key)?.n ?? 0) >= (key.startsWith('a:') ? 30 : 5);
};
const fail = (key: string) => {
  const f = fails.get(key);
  fails.set(key, { n: (f?.n ?? 0) + 1, until: Date.now() + WINDOW });
  if (fails.size > 5000) for (const [k, v] of fails) if (v.until < Date.now()) fails.delete(k);
};

export async function login(username: string, password: string, address: string): Promise<Member | 'blocked' | undefined> {
  const name = username.trim().toLowerCase();
  const keys = [`u:${name}`, `a:${address}`];
  if (keys.some(blocked)) return 'blocked';
  const [row] = await q(`select ${MEMBER_COLS}, m.password_hash from intern_members m where m.username = $1 and m.removed_at is null`, [name]);
  const ok = await verifyPassword(password, row?.password_hash ?? null);
  if (!ok) {
    keys.forEach(fail);
    return undefined;
  }
  keys.forEach((k) => fails.delete(k));
  const { password_hash: _, ...member } = row;
  return member as Member;
}

export async function startSession(cookies: AstroCookies, memberId: number) {
  const token = newToken();
  await q(`insert into intern_sessions (token_hash, member_id, expires_at) values ($1, $2, now() + $3 * interval '1 day')`, [sha(token), memberId, SESSION_DAYS]);
  // The only cookie of the site: needed to stay signed in, set only after a login.
  cookies.set(COOKIE, token, { path: '/', httpOnly: true, secure: true, sameSite: 'lax', maxAge: SESSION_DAYS * 86_400 });
}

export async function sessionMember(cookies: AstroCookies): Promise<Member | undefined> {
  const token = cookies.get(COOKIE)?.value;
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return undefined;
  const [m] = await q(
    `select ${MEMBER_COLS} from intern_sessions s join intern_members m on m.id = s.member_id
     where s.token_hash = $1 and s.expires_at > now() and m.removed_at is null`,
    [sha(token)],
  );
  return m as Member | undefined;
}

export async function endSession(cookies: AstroCookies) {
  const token = cookies.get(COOKIE)?.value;
  if (token) await q(`delete from intern_sessions where token_hash = $1`, [sha(token)]);
  cookies.delete(COOKIE, { path: '/' });
}

// One-time link (invitation or new password). Older open links of the member stop working.
export async function createLink(memberId: number, createdBy: number | null) {
  const token = newToken();
  await q(`delete from intern_tokens where member_id = $1 and used_at is null`, [memberId]);
  await q(`insert into intern_tokens (token_hash, member_id, expires_at, created_by) values ($1, $2, now() + $3 * interval '1 day', $4)`, [sha(token), memberId, LINK_DAYS, createdBy]);
  return `/intern/einladung/${token}`;
}

export async function linkMember(token: string) {
  if (!/^[0-9a-f]{64}$/.test(token)) return undefined;
  const [m] = await q(
    `select m.id, m.username, m.first_name from intern_tokens t join intern_members m on m.id = t.member_id
     where t.token_hash = $1 and t.used_at is null and t.expires_at > now() and m.removed_at is null`,
    [sha(token)],
  );
  return m as { id: number; username: string; first_name: string } | undefined;
}

// Sets the password and uses up the link in one statement, so a link works once even with two requests at a time.
export async function redeemLink(token: string, password: string) {
  const hash = await hashPassword(password);
  const [t] = await q(
    `update intern_tokens set used_at = now() where token_hash = $1 and used_at is null and expires_at > now() returning member_id`,
    [/^[0-9a-f]{64}$/.test(token) ? sha(token) : ''],
  );
  if (!t) return undefined;
  await q(`update intern_members set password_hash = $2 where id = $1 and removed_at is null`, [t.member_id, hash]);
  await q(`delete from intern_sessions where member_id = $1`, [t.member_id]);
  return t.member_id as number;
}

// Change the own password in the profile: needs the current one. Every other session of the member ends, the one
// of this request stays. Returns which field is wrong, or undefined when the new password is set.
export async function changePassword(cookies: AstroCookies, memberId: number, current: string, next: string): Promise<'blocked' | 'current' | 'short' | 'long' | undefined> {
  const key = `p:${memberId}`;
  if (blocked(key)) return 'blocked';
  const [row] = await q(`select password_hash from intern_members where id = $1 and removed_at is null`, [memberId]);
  if (!(await verifyPassword(current, row?.password_hash ?? null))) {
    fail(key);
    return 'current';
  }
  fails.delete(key);
  if (next.length < PASSWORD_MIN) return 'short';
  if (next.length > PASSWORD_MAX) return 'long';
  await q(`update intern_members set password_hash = $2 where id = $1 and removed_at is null`, [memberId, await hashPassword(next)]);
  const token = cookies.get(COOKIE)?.value ?? '';
  await q(`delete from intern_sessions where member_id = $1 and token_hash <> $2`, [memberId, sha(token)]);
  // open one-time links would let someone else set a password again
  await q(`delete from intern_tokens where member_id = $1 and used_at is null`, [memberId]);
  return undefined;
}
