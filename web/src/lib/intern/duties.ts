// The four duties of a home game. Everyone signed in sees who has which duty.
import { q } from '../db';

export const DUTIES = [
  ['tablet', 'Tablet'],
  ['shotclock', '24-Sekunden-Uhr'],
  ['scoreboard', 'Anzeigetafel'],
  ['helper', 'Helfer'],
] as const;
export type DutyKey = (typeof DUTIES)[number][0];
const isDuty = (d: string): d is DutyKey => DUTIES.some(([k]) => k === d);

export async function dutiesFor(matchId: number) {
  const rows = await q(
    `select d.duty, m.id, m.first_name, m.last_name, m.jersey_number
     from intern_duties d join intern_members m on m.id = d.member_id and m.removed_at is null
     where d.match_id = $1`,
    [matchId],
  );
  return DUTIES.map(([key, label]) => {
    const row = rows.find((r) => r.duty === key);
    return { key, label, member: row ? { id: row.id as number, first_name: row.first_name as string, last_name: row.last_name as string, jersey_number: row.jersey_number as number | null } : null };
  });
}

// Take a free duty ("Übernehme ich"). False when someone else was faster.
export async function takeDuty(matchId: number, duty: string, memberId: number, byId: number) {
  if (!isDuty(duty)) return false;
  const rows = await q(`insert into intern_duties (match_id, duty, member_id, assigned_by) values ($1, $2, $3, $4) on conflict do nothing returning duty`, [matchId, duty, memberId, byId]);
  return rows.length > 0;
}

// Coaches assign or reassign a duty; memberId null frees it.
export async function assignDuty(matchId: number, duty: string, memberId: number | null, byId: number) {
  if (!isDuty(duty)) return;
  if (memberId === null) await q(`delete from intern_duties where match_id = $1 and duty = $2`, [matchId, duty]);
  else
    await q(
      `insert into intern_duties (match_id, duty, member_id, assigned_by) values ($1, $2, $3, $4)
       on conflict (match_id, duty) do update set member_id = excluded.member_id, assigned_by = excluded.assigned_by`,
      [matchId, duty, memberId, byId],
    );
}

// Give the own duty back.
export async function dropDuty(matchId: number, duty: string, memberId: number) {
  await q(`delete from intern_duties where match_id = $1 and duty = $2 and member_id = $3`, [matchId, duty, memberId]);
}
