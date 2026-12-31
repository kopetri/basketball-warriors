// Events of the internal area: league games from the DBB data and the weekly trainings, with answers.
import { q } from '../db';
import { seasonGames, TEAM_ID, type Game } from '../data';
import { day, time } from '../format';
import { isCoach, type Member } from './auth';

// Fixed training series (weekday 1 = Monday). Trainings are always in the usual hall.
export const TRAININGS = [
  { weekday: 1, time: '20:00' },
  { weekday: 4, time: '19:00' },
];
export const TRAINING_PLACE = 'Gymnasiumhalle';
const TRAINING_WEEKS = 6; // the list shows trainings this far ahead, games for the whole season
export const REASONS = ['Arbeit', 'Urlaub', 'Privat', 'Sonstiges'] as const;
export type Answer = 'yes' | 'no';

export interface TeamEvent {
  key: string; // "g-<match_id>" or "t-<YYYY-MM-DD>"
  kind: 'training' | 'game';
  date: string;
  time: string | null; // "HH:MM"
  when: string; // "Do 29.10. · 19:00 Uhr"
  title: string; // "Training", "vs. TG Stockach", "bei SV Blitzenreute"
  place: string | null;
  home: boolean;
  cancelled: boolean;
  started: boolean; // answers can change until the event starts
  href: string;
  game?: Game;
}

// German local date and time as sortable strings.
const berlin = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin', dateStyle: 'short', timeStyle: 'short' });
export const now = () => {
  const [date, clock] = berlin.format(new Date()).split(' ');
  return { date, time: clock };
};
const started = (date: string, t: string | null) => {
  const n = now();
  return date < n.date || (date === n.date && (t ?? '23:59') <= n.time);
};
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const weekday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();
const label = (date: string, t: string | null) => `${day(date)}${t ? ` · ${t} Uhr` : ''}`;

function trainingEvent(date: string, t: string, cancelled: boolean): TeamEvent {
  return { key: `t-${date}`, kind: 'training', date, time: t, when: label(date, t), title: 'Training', place: TRAINING_PLACE, home: true, cancelled, started: started(date, t), href: `/intern/training/${date}` };
}
function gameEvent(g: Game): TeamEvent {
  const t = g.kickoff_time ? time(g.kickoff_time) : null;
  return { key: `g-${g.match_id}`, kind: 'game', date: g.kickoff_date, time: t, when: label(g.kickoff_date, t), title: `${g.home ? 'vs.' : 'bei'} ${g.opponent}`, place: g.venue, home: g.home, cancelled: g.cancelled, started: started(g.kickoff_date, t), href: `/intern/spiel/${g.match_id}`, game: g };
}

async function cancelledDays(from: string, to: string) {
  const rows = await q(`select day from intern_cancelled_trainings where team_id = $1 and day between $2 and $3`, [TEAM_ID, from, to]);
  return new Set(rows.map((r) => r.day as string));
}

// One chronological list from today on.
export async function upcomingEvents(): Promise<TeamEvent[]> {
  const today = now().date;
  const until = addDays(today, TRAINING_WEEKS * 7);
  const [games, off] = await Promise.all([seasonGames(), cancelledDays(today, until)]);
  const events = games.filter((g) => g.kickoff_date && g.kickoff_date >= today && !g.played).map(gameEvent);
  for (let d = today; d <= until; d = addDays(d, 1)) {
    const slot = TRAININGS.find((t) => t.weekday === weekday(d));
    if (slot) events.push(trainingEvent(d, slot.time, off.has(d)));
  }
  return events.filter((e) => !e.started).sort((a, b) => `${a.date} ${a.time ?? ''}`.localeCompare(`${b.date} ${b.time ?? ''}`));
}

export async function eventByKey(key: string): Promise<TeamEvent | undefined> {
  const t = /^t-(\d{4}-\d{2}-\d{2})$/.exec(key);
  if (t) {
    // a real calendar day, and not further ahead than the list goes: nothing is stored for made-up dates
    const ms = Date.parse(`${t[1]}T12:00:00Z`);
    if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== t[1] || t[1] > addDays(now().date, TRAINING_WEEKS * 7)) return undefined;
    const slot = TRAININGS.find((s) => s.weekday === weekday(t[1]));
    if (!slot) return undefined;
    return trainingEvent(t[1], slot.time, (await cancelledDays(t[1], t[1])).has(t[1]));
  }
  const g = /^g-(\d{1,9})$/.exec(key);
  if (!g) return undefined;
  const found = (await seasonGames()).find((x) => x.match_id === Number(g[1]));
  return found && gameEvent(found);
}

// Own answers for a list of events: key → { answer, reason }.
export async function ownAnswers(memberId: number, keys: string[]) {
  const rows = await q(`select event_key, answer, reason from intern_responses where member_id = $1 and event_key = any($2)`, [memberId, keys]);
  return new Map(rows.map((r) => [r.event_key as string, { answer: r.answer as Answer, reason: r.reason as string | null }]));
}

// Counts for coaches: key → { yes, no, open }, over all members of the team.
export async function tallies(keys: string[]) {
  const [{ n }] = await q(`select count(*)::int as n from intern_members where team_id = $1 and removed_at is null`, [TEAM_ID]);
  const rows = await q(
    `select r.event_key, count(*) filter (where r.answer = 'yes')::int as yes, count(*) filter (where r.answer = 'no')::int as no
     from intern_responses r join intern_members m on m.id = r.member_id and m.removed_at is null and m.team_id = $1
     where r.event_key = any($2) group by 1`,
    [TEAM_ID, keys],
  );
  const map = new Map(keys.map((k) => [k, { yes: 0, no: 0, open: n as number }]));
  for (const r of rows) map.set(r.event_key, { yes: r.yes, no: r.no, open: n - r.yes - r.no });
  return map;
}

// Everyone's answer to one event (coaches only): members with answer 'yes' | 'no' | null and the reason.
export async function answersFor(key: string) {
  return q(
    `select m.id, m.first_name, m.last_name, m.jersey_number, r.answer, r.reason
     from intern_members m left join intern_responses r on r.member_id = m.id and r.event_key = $2
     where m.team_id = $1 and m.removed_at is null
     order by m.jersey_number nulls last, m.first_name`,
    [TEAM_ID, key],
  );
}

// Saves an answer. Returns an error text for the form, or undefined when saved.
// byId: who entered it (the member, or a coach for someone else).
export async function respond(memberId: number, key: string, answer: Answer | 'open', reason: string | null, byId: number) {
  const e = await eventByKey(key);
  if (!e) return 'Diesen Termin gibt es nicht.';
  if (e.started) return 'Der Termin hat schon begonnen.';
  if (e.cancelled) return 'Der Termin fällt aus.';
  if (answer === 'open') {
    await q(`delete from intern_responses where member_id = $1 and event_key = $2`, [memberId, key]);
  } else {
    if (answer === 'no' && !REASONS.includes(reason as any)) return 'Wähl einen Grund.';
    await q(
      `insert into intern_responses (member_id, event_key, answer, reason, updated_by) values ($1, $2, $3, $4, $5)
       on conflict (member_id, event_key) do update set answer = excluded.answer, reason = excluded.reason, updated_by = excluded.updated_by, updated_at = now()`,
      [memberId, key, answer, answer === 'no' ? reason : null, byId],
    );
  }
  // Without a "yes" nobody keeps a seat in a car; after a new "yes" the car is chosen again.
  if (answer !== 'yes' && e.game) await q(`delete from intern_ride_passengers where match_id = $1 and member_id = $2`, [e.game.match_id, memberId]);
  return undefined;
}

export async function cancelTraining(date: string, byId: number) {
  const e = await eventByKey(`t-${date}`);
  if (!e || e.started) return false;
  await q(`insert into intern_cancelled_trainings (team_id, day, cancelled_by) values ($1, $2, $3) on conflict do nothing`, [TEAM_ID, date, byId]);
  return true;
}

// Label of an event for sheets and forms: "Sa 31.10. · vs. TG Stockach".
export const eventLabel = (e: TeamEvent) => `${day(e.date)} · ${e.title}`;

// Result of an answer form: saved (or refused without a form to show), or the sheet to render again with its error.
export type AnswerPost = { done: true; target?: number } | { done: false; sheet: 'absage' | 'antwort'; error: string; target?: number; picked?: string };

// Handles the answer actions of a posted form: "answer" (own yes), "absage" (own no with a reason) and
// "answer-for" (a coach enters for someone; field "member", field "antwort" = "yes" or "no:<reason>").
// Returns undefined when the action is none of them. Every check happens here, hidden fields are not trusted.
export async function answerPost(action: string, form: FormData, member: Member, key: string): Promise<AnswerPost | undefined> {
  if (action === 'answer') {
    await respond(member.id, key, 'yes', null, member.id);
    return { done: true };
  }
  if (action === 'absage') {
    const reason = String(form.get('grund') ?? '');
    if (!REASONS.includes(reason as any)) return { done: false, sheet: 'absage', error: 'Wähl einen Grund.' };
    await respond(member.id, key, 'no', reason, member.id);
    return { done: true };
  }
  if (action === 'answer-for') {
    if (!isCoach(member)) return { done: true };
    const target = Number(form.get('member'));
    if (!Number.isInteger(target) || !(await answersFor(key)).some((m) => m.id === target)) return { done: true };
    const picked = String(form.get('antwort') ?? '');
    const reason = picked.startsWith('no:') ? picked.slice(3) : null;
    if (picked !== 'yes' && !REASONS.includes(reason as any)) return { done: false, sheet: 'antwort', error: 'Wähl eine Antwort.', target };
    await respond(target, key, reason ? 'no' : 'yes', reason, member.id);
    return { done: true, target };
  }
  return undefined;
}
