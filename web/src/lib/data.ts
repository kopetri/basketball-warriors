// All website reads. The "web" database role can only SELECT the tables used here.
// Player names, photos and statistics are shown only when released (see MEMBER_JOIN); everyone else stays anonymous.
import { q } from './db';

export const TEAM_ID = Number(process.env.TEAM_ID);

const GAME_SQL = `
  select g.*, l.name as league_name, l.season_id, l.season_name,
         h.name as home_name, a.name as guest_name
  from dbb_games g
  join dbb_leagues l using (liga_id)
  join dbb_teams h on h.team_permanent_id = g.home_team_id
  join dbb_teams a on a.team_permanent_id = g.guest_team_id`;

const CURRENT_SEASON = `(select max(l.season_id) from dbb_games g join dbb_leagues l using (liga_id)
                         where $1 in (g.home_team_id, g.guest_team_id))`;

export function shapeGame(g: any) {
  const home = g.home_team_id === TEAM_ID;
  const played = g.home_score !== null;
  const us = home ? g.home_score : g.guest_score;
  const them = home ? g.guest_score : g.home_score;
  return {
    ...g,
    home,
    played,
    // result reported but not yet confirmed by the federation
    provisional: played && !g.confirmed,
    venue: g.venue_name?.trim() || null,
    address: g.venue_street ? `${g.venue_street.trim()}, ${[g.venue_zip, g.venue_city].filter(Boolean).join(' ').trim()}` : null,
    us,
    them,
    won: played && us > them,
    opponent: home ? g.guest_name : g.home_name,
    href: `/spiele/${g.match_id}`,
  };
}
export type Game = ReturnType<typeof shapeGame>;

export async function seasonGames(): Promise<Game[]> {
  const rows = await q(
    `${GAME_SQL} where $1 in (g.home_team_id, g.guest_team_id) and l.season_id = ${CURRENT_SEASON}
     order by g.kickoff_date, g.kickoff_time`,
    [TEAM_ID],
  );
  return rows.map(shapeGame);
}

export async function game(matchId: number): Promise<Game | undefined> {
  const [row] = await q(`${GAME_SQL} where g.match_id = $1 and $2 in (g.home_team_id, g.guest_team_id)`, [matchId, TEAM_ID]);
  return row && shapeGame(row);
}

export async function standings() {
  return q(
    `select s.*, t.name, l.name as league_name
     from dbb_standings s
     join dbb_teams t using (team_permanent_id)
     join dbb_leagues l using (liga_id)
     where l.season_id = ${CURRENT_SEASON}
       and s.liga_id in (select liga_id from dbb_standings where team_permanent_id = $1)
     order by s.liga_id, s.rank`,
    [TEAM_ID],
  );
}

// What the public pages may show of a player. A member of the internal area decides this himself in his profile
// (three switches; the member belongs to the roster entry with the same jersey number). Players without a member
// account fall back to the consent flag an editor sets in the CMS.
const MEMBER_JOIN = (team: string) => `left join intern_members m on m.team_id = ${team} and m.jersey_number = p.jersey_number and m.removed_at is null`;
const NAME_OK = `coalesce(m.show_name, p.consent)`;
const PHOTO_OK = `coalesce(m.show_photo, p.consent)`;
const STATS_OK = `coalesce(m.show_stats, p.consent)`;

// Our player lines of one game. Opponents only as team totals. A line carries a name only when the player shows
// both name and statistics; everyone else is "Spieler".
export async function boxScore(matchId: number) {
  const lines = await q(
    `select s.*, x.slug, x.first_name, x.last_name, x.jersey_number
     from dbb_player_game_stats s
     left join (select p.dbb_person, p.slug, p.first_name, p.last_name, p.jersey_number from players p ${MEMBER_JOIN('$2')}
                where p.status = 'published' and ${NAME_OK} and ${STATS_OK}) x on x.dbb_person = s.person_id
     where s.match_id = $1 and s.team_permanent_id = $2
     order by s.points desc, s.line`,
    [matchId, TEAM_ID],
  );
  const [opponent] = await q(
    `select sum(points)::int as points, sum(fg2_made)::int as fg2_made, sum(fg3_made)::int as fg3_made,
            sum(ft_made)::int as ft_made, sum(ft_attempted)::int as ft_attempted, sum(fouls)::int as fouls
     from dbb_player_game_stats where match_id = $1 and team_permanent_id <> $2`,
    [matchId, TEAM_ID],
  );
  return { lines, opponent };
}

const STATS = `count(s.id)::int as games, coalesce(sum(s.points), 0)::int as points,
  coalesce(sum(s.fg2_made), 0)::int as fg2_made, coalesce(sum(s.fg3_made), 0)::int as fg3_made,
  coalesce(sum(s.ft_made), 0)::int as ft_made, coalesce(sum(s.ft_attempted), 0)::int as ft_attempted,
  coalesce(sum(s.fouls), 0)::int as fouls, coalesce(sum(s.eff), 0)::int as eff`;

const SEASON_LINES = `select s.* from dbb_player_game_stats s
  join dbb_games g using (match_id) join dbb_leagues l using (liga_id)
  where s.team_permanent_id = $1 and l.season_id = ${CURRENT_SEASON}`;

// Every published player gets a card with number and position. Name (and the name-based slug), photo and clip,
// statistics each need their own release; without the name the player page lives at /team/nr-<number>.
const PLAYER_GATE = `p.id, p.jersey_number, p.position,
  ${NAME_OK} as show_name, ${PHOTO_OK} as show_photo, ${STATS_OK} as show_stats,
  case when ${NAME_OK} then p.slug end as slug,
  case when ${NAME_OK} then p.first_name end as first_name,
  case when ${NAME_OK} then p.last_name end as last_name,
  case when ${PHOTO_OK} then p.photo end as photo,
  case when ${PHOTO_OK} then p.clip end as clip`;

export function playerHref(p: { show_name: boolean; slug: string | null; jersey_number: number | null }) {
  if (p.show_name && p.slug) return `/team/${p.slug}`;
  return p.jersey_number !== null ? `/team/nr-${p.jersey_number}` : undefined;
}
export const playerName = (p: { first_name: string | null; last_name: string | null }) =>
  [p.first_name, p.last_name].filter(Boolean).join(' ');

export async function roster() {
  const rows = await q(
    `select ${PLAYER_GATE}, ${STATS}
     from players p ${MEMBER_JOIN('$1')}
     left join (${SEASON_LINES}) s on s.person_id = p.dbb_person and ${STATS_OK}
     where p.status = 'published'
     group by p.id, m.id
     order by p.sort nulls last, p.jersey_number nulls last, p.id`,
    [TEAM_ID],
  );
  return rows.map((p) => ({ ...p, name: playerName(p), href: playerHref(p) }));
}

// key: the slug of a player who shows his name, or "nr-<number>" for a published player who does not.
export async function player(key: string) {
  const nr = /^nr-(\d{1,3})$/.exec(key);
  const [p] = await q(
    `select ${PLAYER_GATE}, case when ${NAME_OK} then p.bio end as bio,
            case when ${STATS_OK} then p.dbb_person end as dbb_person, ${STATS}
     from players p ${MEMBER_JOIN('$1')}
     left join (${SEASON_LINES}) s on s.person_id = p.dbb_person and ${STATS_OK}
     where p.status = 'published' and ${nr ? `not ${NAME_OK} and p.jersey_number = $2::int` : `${NAME_OK} and p.slug = $2`}
     group by p.id, m.id`,
    [TEAM_ID, nr ? nr[1] : key],
  );
  if (!p) return undefined;
  const log = p.dbb_person
    ? await q(
        `select x.*, row_to_json(s) as line
         from (${GAME_SQL}) x join dbb_player_game_stats s on s.match_id = x.match_id
         where s.person_id = $1 and s.team_permanent_id = $2 and x.season_id = ${CURRENT_SEASON.replace('$1', '$2')}
         order by x.kickoff_date`,
        [p.dbb_person, TEAM_ID],
      )
    : [];
  return { ...p, name: playerName(p), log: log.map((row) => ({ ...shapeGame(row), line: row.line })) };
}

// Partner logos for the start page. The collection is created by cms/bootstrap.mjs; until that has run (and the
// sync has granted SELECT) the table is missing or unreadable, and the page shows no logos instead of failing.
export async function partners() {
  try {
    return await q(`select name, url, logo from partners where status = 'published' order by sort nulls last, name`);
  } catch (e: any) {
    if (e?.code === '42P01' || e?.code === '42501') return [];
    throw e;
  }
}

export async function newsList(limit = 50) {
  return q(
    `select id, slug, title, summary, cover, date_published from news
     where status = 'published' and date_published <= now()
     order by date_published desc limit $1`,
    [limit],
  );
}

export async function newsPost(slug: string) {
  const [n] = await q(`select * from news where slug = $1 and status = 'published' and date_published <= now()`, [slug]);
  return n;
}

export async function page(slug: string) {
  const [p] = await q(`select title, body from pages where slug = $1`, [slug]);
  return p;
}

export async function isPlayerPhoto(id: string) {
  const [r] = await q(`select exists (select 1 from players where photo = $1::uuid and status = 'published') as ok`, [id]);
  return r.ok as boolean;
}

// Files are served only when a published page, post, partner or consented player references them.
export async function isPublicFile(id: string) {
  const [r] = await q(
    `select exists (
       select 1 from players p ${MEMBER_JOIN('$2')} where $1::uuid in (p.photo, p.clip) and ${PHOTO_OK} and p.status = 'published'
       union all select 1 from news where cover = $1::uuid and status = 'published'
       union all select 1 from news where status = 'published' and body like '%' || $1 || '%'
       union all select 1 from pages where body like '%' || $1 || '%'
     ) as ok`,
    [id, TEAM_ID],
  );
  if (r.ok) return true;
  try {
    const [p] = await q(`select exists (select 1 from partners where logo = $1::uuid and status = 'published') as ok`, [id]);
    return p.ok as boolean;
  } catch (e: any) {
    if (e?.code === '42P01' || e?.code === '42501') return false;
    throw e;
  }
}
