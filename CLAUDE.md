# CLAUDE.md

Website of the basketball team TG Bad Waldsee Warriors (https://warriors.hartwig-bw.de). Overview and commands: `README.md`.
Why things are built this way: `docs/architecture.md`. How the design system maps to the code: `docs/design.md`. Quirks of the basketball-bund.net (DBB) data: `docs/research.md`, part 1.

## This repo is public

Every commit is visible to the world. Before committing, check the diff for personal data and secrets:

- Test data and docs use placeholders for people (`Vorname` / `Person1`, `Max Mustermann`, IDs from `100001`).
  Real names, photos, emails and DBB person IDs of players or referees come only from the database at runtime.
- Secrets live only in `.env` on the server (`.env.example` lists the names). Code reads them from the environment.
- Server internals (IP addresses, other services on the server, tunnel IDs) stay out of the repo.

## Branches and deploying

Work on `develop` or a branch off it, and open pull requests into `develop` (the default branch).
`main` is production: every merge into `main` deploys to the server within 5 minutes. Merges into `main` are done by
the repo owner (`kopetri`), so your pull requests target `develop`.

## Consent gate

Players appear by name, photo or statistics only when released: a member of the internal area releases each of the
three in his profile (he belongs to the CMS player with the same jersey number); a player without a member account
needs `consent = true` in the CMS. The CMS record has to be `status = 'published'` in both cases. Without a release a published player still has a card with jersey number and position (and a page
at `/team/nr-<number>`, never under the name-based slug); in box scores everyone without consent shows as "Spieler".
This gate is about showing, not storing: the database may hold all names from the DBB data (our players, opponents,
referees), and `dbb_raw` keeps the API responses unfiltered. Every query that touches players or box scores keeps this
gate (see `MEMBER_JOIN`, `PLAYER_GATE`, `boxScore`, `roster`, `player` and `isPublicFile` in `web/src/lib/data.ts`).

## Website (`web/`)

- Astro, server-rendered. Pages query Postgres directly through `web/src/lib/data.ts`; the database role `web` may only
  SELECT the tables listed in `WEB_TABLES` in `sync/sync.mjs`, so a new table needs an entry there.
- Images: `media(id, width)` from `web/src/lib/format.ts`, served by `web/src/pages/media/[id].ts`, which allows the
  widths 320, 640, 960 and 1600 only. Videos (player intro clips, `players.clip`): `video(id)`, served as the original
  file with Range support (Safari needs it). Only files referenced by published content pass (`isPublicFile`).
  The CMS itself is not reachable from the internet.
- Design: the design system "TG Bad Waldsee Warriors" (Claude Design). `web/src/styles/warriors.css` is a verbatim copy
  of its `components/bundle.css` (tokens as CSS variables, text styles `.h1` to `.h6`, `.copy`, `.meta`, components);
  change styles in the design system first, then copy the file. Website-only rules (font files, CMS prose, widths the
  design does not cover) live in `web/src/styles/site.css`. Pages use these classes, no scoped colours or font sizes.
  Font: Archivo, self-hosted from `@fontsource-variable/archivo`. The public pages set no cookies and load nothing from
  other servers (German privacy law); the only cookie is the session of the internal area, set after a login.
- Navigation: Team, Spiele, Mitmachen. `/spiele` holds schedule and table as tabs (`?ansicht=tabelle`); `/spielplan`
  and `/tabelle` redirect there. News pages still exist but are not linked (content concept). `/kalender.ics` is the
  calendar feed of all games.
- Text on the site is German. Dates come from the database as `YYYY-MM-DD` strings; format them with the helpers in
  `web/src/lib/format.ts`.
- Check layout at 390 px width too: no horizontal page scroll; wide tables scroll inside `.table-scroll`.

## Internal area (`/intern`)

Overview for people: `docs/internal-area.md`. Rules for changes:

- Everything under `/intern` needs a session; `web/src/middleware.ts` guards it, checks the Origin of every form and
  keeps the pages out of caches and search engines. `Astro.locals.member` is the signed-in member.
- Every action is a plain form POST to its own page and is checked on the server: role (`isCoach`, `isAdmin` in
  `web/src/lib/intern/auth.ts`), event (`eventByKey`), member. Never trust hidden fields.
- Players never see other people's answers or counts; rides and home game duties are visible to everyone signed in.
  Reasons for a "no" come from a fixed list, there is no free text (no health data).
- Sheets (drawers) are a server-rendered state of the page (query parameter, `components/intern/Sheet.astro`).
- The tables `intern_*` are the only ones the `web` role may write (`WEB_WRITE_TABLES` in `sync/sync.mjs`).
- Member data, photos and internal links never go into the repo; tests and docs use placeholders.

## Checks before a pull request

- `node --test sync/map.test.mjs`
- `cd web && npm run build`
- For UI changes: run the local stack (README, "Local development") and look at the changed pages on desktop and mobile.

## LLM Wiki

The owner's machine has a local, gitignored wiki about this website's infrastructure at `wiki/`; skip this if the folder is missing.
Read `wiki/index.md` before answering infrastructure questions. Full conventions in `wiki/SCHEMA.md`. Ingest and query
workflows live in the `llm-wiki` skill. Never copy server internals from the wiki into tracked files.
