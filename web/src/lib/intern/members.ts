// Members of the internal area: list, invite, roles, remove, own profile.
import { q } from '../db';
import { TEAM_ID } from '../data';
import { createLink, type Member, type Role } from './auth';

export const ROLES: [Role, string][] = [
  ['spieler', 'Spieler'],
  ['trainer', 'Trainer'],
  ['admin', 'Admin'],
];
export const fullName = (m: { first_name: string; last_name: string }) => [m.first_name, m.last_name].filter(Boolean).join(' ');

export interface MemberRow extends Member {
  state: 'aktiv' | 'eingeladen' | 'abgelaufen'; // signed up, open invitation, invitation expired or none
  photo: string | null; // CMS file id of the photo of the roster entry with the same number; shown to everyone signed in
  position: string | null; // position of that roster entry
}

export async function listMembers(): Promise<MemberRow[]> {
  return q(
    `select m.id, m.team_id, m.username, m.first_name, m.last_name, m.jersey_number, m.role,
            m.show_name, m.show_photo, m.show_stats, p.photo, p.position,
            case when m.password_hash is not null then 'aktiv'
                 when exists (select 1 from intern_tokens t where t.member_id = m.id and t.used_at is null and t.expires_at > now()) then 'eingeladen'
                 else 'abgelaufen' end as state
     from intern_members m left join players p on p.jersey_number = m.jersey_number and p.status = 'published'
     where m.team_id = $1 and m.removed_at is null
     order by m.jersey_number nulls last, m.first_name, m.last_name`,
    [TEAM_ID],
  ) as Promise<MemberRow[]>;
}

export async function memberById(id: number): Promise<MemberRow | undefined> {
  return (await listMembers()).find((m) => m.id === id);
}

// Photo ids by member id, for avatars in lists (photos are visible to everyone signed in).
export async function memberPhotos() {
  const rows = await q(`select m.id, p.photo from intern_members m join players p on p.jersey_number = m.jersey_number and p.status = 'published' where m.team_id = $1 and m.removed_at is null and p.photo is not null`, [TEAM_ID]);
  return new Map(rows.map((r) => [r.id as number, r.photo as string]));
}

const slugName = (s: string) =>
  s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '');

const USERNAME = /^[a-z0-9][a-z0-9._-]{1,29}$/;

// Creates the member and the one-time link. Without a login name it is derived from the first name and made unique.
export async function inviteMember(input: { first_name: string; last_name: string; jersey_number: number | null; role: Role; username?: string }, by: Member) {
  const first = input.first_name.trim().slice(0, 40);
  if (!first) return { error: 'Gib den Vornamen an.' };
  if (input.jersey_number !== null) {
    if (!Number.isInteger(input.jersey_number) || input.jersey_number < 0 || input.jersey_number > 99) return { error: 'Rückennummer zwischen 0 und 99.' };
    const [used] = await q(`select 1 from intern_members where team_id = $1 and jersey_number = $2 and removed_at is null`, [TEAM_ID, input.jersey_number]);
    if (used) return { error: 'Diese Rückennummer hat schon jemand.' };
  }
  if (input.role !== 'spieler' && by.role !== 'admin') return { error: 'Nur Admins vergeben Trainer- und Adminrechte.' };
  let username = (input.username ?? '').trim().toLowerCase();
  if (username) {
    if (!USERNAME.test(username)) return { error: '2 bis 30 Zeichen: Kleinbuchstaben, Ziffern, Punkt oder Bindestrich.' };
    // login names stay unique for good, also those of removed members
    const [taken] = await q(`select 1 from intern_members where username = $1`, [username]);
    if (taken) return { error: 'Diesen Anmeldenamen gibt es schon.' };
  } else {
    const base = slugName(first) || 'mitglied';
    const taken = new Set((await q(`select username from intern_members where username like $1`, [`${base}%`])).map((r) => r.username));
    username = base;
    for (let i = 2; taken.has(username); i++) username = `${base}${i}`;
  }
  const [m] = await q(
    `insert into intern_members (team_id, username, first_name, last_name, jersey_number, role) values ($1, $2, $3, $4, $5, $6) returning id`,
    [TEAM_ID, username, first, input.last_name.trim().slice(0, 40), input.jersey_number, input.role],
  );
  return { id: m.id as number, username, link: await createLink(m.id, by.id) };
}

// New one-time link for an existing member (invitation again, or forgotten password).
export async function renewLink(memberId: number, by: Member) {
  const m = await memberById(memberId);
  if (!m) return undefined;
  if (m.role !== 'spieler' && by.role !== 'admin') return undefined;
  return createLink(memberId, by.id);
}

// The active admins of the team, locked for the statement: two admins acting at the same moment wait for each other,
// so the check "another admin stays" cannot pass twice.
const OTHER_ADMIN = `with admins as materialized (select id from intern_members where team_id = $2 and role = 'admin' and removed_at is null order by id for update)`;

// Only admins change roles; the last admin stays admin.
export async function setRole(memberId: number, role: Role, by: Member) {
  if (by.role !== 'admin' || !['spieler', 'trainer', 'admin'].includes(role)) return 'Nur Admins vergeben Rechte.';
  const rows = await q(
    `${OTHER_ADMIN}
     update intern_members set role = $3 where id = $1 and team_id = $2 and removed_at is null
       and ($3 = 'admin' or exists (select 1 from admins where id <> $1)) returning id`,
    [memberId, TEAM_ID, role],
  );
  return rows.length ? undefined : 'Mindestens ein Admin muss bleiben.';
}

// Removing ends all sessions and frees answers, rides and duties of future events. Coaches remove players, admins
// anyone but themselves; the last admin stays.
export async function removeMember(memberId: number, by: Member) {
  const m = await memberById(memberId);
  if (!m) return 'Dieses Mitglied gibt es nicht.';
  if (m.id === by.id) return 'Du kannst dich nicht selbst entfernen.';
  if (m.role !== 'spieler' && by.role !== 'admin') return 'Nur Admins entfernen Trainer und Admins.';
  const rows = await q(
    `${OTHER_ADMIN}
     update intern_members set removed_at = now(), password_hash = null, show_name = false, show_photo = false, show_stats = false
     where id = $1 and team_id = $2 and removed_at is null and exists (select 1 from admins where id <> $1) returning id`,
    [memberId, TEAM_ID],
  );
  if (!rows.length) return 'Mindestens ein Admin muss bleiben.';
  await q(`delete from intern_sessions where member_id = $1`, [memberId]);
  await q(`delete from intern_tokens where member_id = $1`, [memberId]);
  await q(`delete from intern_ride_passengers where member_id = $1`, [memberId]);
  await q(`delete from intern_rides where driver_id = $1`, [memberId]);
  await q(`delete from intern_duties where member_id = $1`, [memberId]);
  await q(`delete from intern_responses where member_id = $1`, [memberId]);
  return undefined;
}

// The three switches of the own profile: what the public site may show.
export async function setVisibility(memberId: number, v: { show_name: boolean; show_photo: boolean; show_stats: boolean }) {
  await q(`update intern_members set show_name = $2, show_photo = $3, show_stats = $4 where id = $1 and removed_at is null`, [memberId, v.show_name, v.show_photo, v.show_stats]);
}
