// Dates come as 'YYYY-MM-DD' strings in German local time; format them as UTC so no day shifts happen.
const longFmt = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const newsFmt = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Berlin' });

const weekdayShort = new Intl.DateTimeFormat('de-DE', { weekday: 'short', timeZone: 'UTC' });
const weekdayLong = new Intl.DateTimeFormat('de-DE', { weekday: 'long', timeZone: 'UTC' });
const dayMonth = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.`;

// Short form for schedules and tables: "Sa 31.10."
export const day = (d: string | null) =>
  d ? `${weekdayShort.format(new Date(`${d}T12:00:00Z`)).replace('.', '')} ${dayMonth(d)}` : 'Termin offen';
// Long form for the game tile, without the year: "Samstag 31.10. um 11:00 Uhr"
export const when = (d: string | null, t: string | null) =>
  d ? `${weekdayLong.format(new Date(`${d}T12:00:00Z`))} ${dayMonth(d)}${t ? ` um ${t.slice(0, 5)} Uhr` : ''}` : 'Termin offen';
// Signed numbers with a real minus sign: "+8", "−26"
export const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
export const minus = (n: number) => (n < 0 ? `−${-n}` : String(n));
// "2026/2027" → "2026/27"
export const season = (name: string | null) => (name ?? '').replace(/^(\d{4})\D+\d{2}(\d{2})$/, '$1/$2');
export const longDay = (d: string | null) => (d ? longFmt.format(new Date(`${d}T12:00:00Z`)) : 'Termin offen');
export const time = (t: string | null) => (t ? t.slice(0, 5) : '');
export const newsDate = (d: Date | string) => newsFmt.format(new Date(d));
export const pct = (made: number, att: number) => (att ? `${Math.round((100 * made) / att)} %` : '–');
export const avg = (total: number, games: number) => (games ? (total / games).toFixed(1).replace('.', ',') : '–');

// Editor HTML links images to Directus (behind Cloudflare Access); point them at the public /media proxy.
// shortcut: editor HTML is rendered unsanitised; editors are trusted and the site has no sessions. Sanitise if untrusted editors get access.
export const publicHtml = (html: string | null) =>
  (html ?? '').replace(/(?:https?:\/\/[^"'\s]+)?\/assets\/([0-9a-f-]{36})(?:\?[^"'\s]*)?/g, '/media/$1?w=960');

export const media = (id: string, w: 320 | 640 | 960 | 1600 = 640) => `/media/${id}?w=${w}`;
export const video = (id: string) => `/media/${id}`;

// "Partner werden" opens a mail with a subject. CONTACT_EMAIL is optional; without it the mail has no recipient yet.
export const partnerMail = `mailto:${process.env.CONTACT_EMAIL ?? ''}?subject=${encodeURIComponent('Partner der Warriors werden')}`;
export const mapUrl = (venue: string, address: string | null) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([venue, address].filter(Boolean).join(', '))}`;
