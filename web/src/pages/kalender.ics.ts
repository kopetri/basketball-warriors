// All games of the season as a calendar feed that phones can subscribe to.
import type { APIRoute } from 'astro';
import { seasonGames } from '../lib/data';

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/([,;])/g, '\\$1').replace(/\r?\n/g, '\\n');
// Lines longer than 75 octets are folded (RFC 5545).
const fold = (line: string) => {
  const out: string[] = [];
  let cur = '';
  let bytes = 0;
  for (const ch of line) {
    const n = Buffer.byteLength(ch);
    if (bytes + n > 74) {
      out.push(cur);
      cur = ' ';
      bytes = 1;
    }
    cur += ch;
    bytes += n;
  }
  out.push(cur);
  return out.join('\r\n');
};
const compact = (d: string) => d.replaceAll('-', '');
const nextDay = (d: string) => new Date(Date.parse(`${d}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
// Kickoff is German local time; games are booked with two hours.
const local = (d: string, t: string, plusHours = 0) => {
  const at = new Date(Date.parse(`${d}T${t.slice(0, 5)}:00Z`) + plusHours * 3_600_000).toISOString();
  return `${at.slice(0, 10).replaceAll('-', '')}T${at.slice(11, 19).replaceAll(':', '')}`;
};

export const GET: APIRoute = async ({ url }) => {
  const games = await seasonGames();
  const origin = process.env.SITE_URL ?? url.origin;
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//TG Bad Waldsee Warriors//Spielplan//DE',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:TG Bad Waldsee Warriors',
    'X-WR-TIMEZONE:Europe/Berlin',
    'REFRESH-INTERVAL;VALUE=DURATION:PT12H',
    'X-PUBLISHED-TTL:PT12H',
  ];
  for (const g of games) {
    if (!g.kickoff_date) continue;
    lines.push('BEGIN:VEVENT', `UID:spiel-${g.match_id}@warriors`, `DTSTAMP:${stamp}`);
    if (g.kickoff_time) {
      lines.push(`DTSTART;TZID=Europe/Berlin:${local(g.kickoff_date, g.kickoff_time)}`, `DTEND;TZID=Europe/Berlin:${local(g.kickoff_date, g.kickoff_time, 2)}`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${compact(g.kickoff_date)}`, `DTEND;VALUE=DATE:${compact(nextDay(g.kickoff_date))}`);
    }
    const summary = `${g.home ? 'Heim' : 'Auswärts'}: Warriors ${g.home ? 'vs.' : 'bei'} ${g.opponent}${g.played ? ` (${g.us}:${g.them})` : ''}`;
    lines.push(`SUMMARY:${esc(summary)}`);
    const place = [g.venue, g.address].filter(Boolean).join(', ');
    if (place) lines.push(`LOCATION:${esc(place)}`);
    lines.push(`DESCRIPTION:${esc(`${g.league_name}, ${g.match_day}. Spieltag`)}`, `URL:${origin}${g.href}`);
    if (g.cancelled) lines.push('STATUS:CANCELLED');
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return new Response(lines.map(fold).join('\r\n') + '\r\n', {
    headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'inline; filename="warriors.ics"', 'Cache-Control': 'public, max-age=3600' },
  });
};
