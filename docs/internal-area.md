# Internal area (`/intern`)

The team's own area behind a login. It is meant to replace the myteam app: who comes to training and to games,
who drives to away games, who takes which duty at home games. Built after the page "Dashboard" of the design
canvas (see `docs/design.md`).

## What members can do

| | Player | Coach | Admin |
|---|---|---|---|
| Answer trainings and games ("Bin dabei" / "Kann nicht") | yes | yes | yes |
| See, offer and join rides to away games | yes | yes | yes |
| See and take home game duties | yes | yes | yes |
| See everyone's answers and the reason for a "no" | no | yes | yes |
| Enter an answer for someone else, assign duties | no | yes | yes |
| Cancel a single training | no | yes | yes |
| Invite and remove players, create a new link for a player | no | yes | yes |
| Invite and remove coaches and admins, change roles | no | no | yes |

Rules that shaped the code:

- A "no" needs a reason from a fixed list (Arbeit, Urlaub, Privat, Sonstiges). There is no free text, so no health
  data can end up in the database. Only coaches and admins see the reason.
- Players never see other people's answers or counts. Rides and duties are the two exceptions: everyone signed in
  sees them.
- Answers can change until the event starts. Whoever says "no" loses the seat in a car.
- No mail, no push, no reminders. A coach or admin creates a one-time link and passes it on himself.
- No self sign-up.

## Routes

| Route | Content |
|---|---|
| `/intern/anmelden` | login |
| `/intern/einladung/<token>` | set a password from a one-time link (invitation and forgotten password) |
| `/intern` | list of events from today on: trainings of the next six weeks, all remaining league games |
| `/intern/training/<date>` | one training; coaches see the three groups and can cancel it |
| `/intern/spiel/<id>` | one game; home: the four duties, away: rides |
| `/intern/spiel/<id>/fahrt` | offer a ride (only after an own "yes") |
| `/intern/mitglieder`, `/intern/mitglieder/einladen` | members, invitation (coaches and admins) |
| `/intern/profil` | own data, three switches for the public pages, change password, sign out |
| `/intern/abmelden` | sign out (POST) |

Every action is a plain HTML form that posts to its own page and redirects. The pages work without JavaScript;
scripts only add focus handling and "copy link". Drawers ("sheets") are a state of the page chosen by a query
parameter (`?absage=...`), rendered on the server.

## Data

All tables are in `sync/schema.sql` and start with `intern_`. The sync creates them at start.

| Table | Content |
|---|---|
| `intern_members` | user name, first and last name, jersey number, role, password hash, the three visibility switches, `removed_at` |
| `intern_tokens` | one-time links: SHA-256 of the token, member, expiry, used |
| `intern_sessions` | sessions: SHA-256 of the token, member, expiry |
| `intern_responses` | answer per member and event (`g-<match_id>` or `t-<date>`), reason |
| `intern_cancelled_trainings` | cancelled training days |
| `intern_rides`, `intern_ride_passengers` | ride offers and who rides along |
| `intern_duties` | who has which of the four duties of a home game |

- **Trainings are not stored.** They are a fixed weekly series in `web/src/lib/intern/events.ts` (`TRAININGS`:
  Monday 20:00, Thursday 19:00, hall "Gymnasiumhalle"). Only cancelled days are stored. Changing a training time
  means changing that constant.
- **League games** come from the DBB tables as before.
- **Roster link.** A member belongs to the CMS player with the same jersey number. Through this link the member's
  photo appears internally and his three switches (name, photo, statistics) decide what the public pages show.
  A player without a member account falls back to the `consent` flag in the CMS (`MEMBER_JOIN` in
  `web/src/lib/data.ts`).
- **Removing a member** sets `removed_at`, clears the password and deletes his sessions, links, answers, rides
  and duties. The row stays so that old references do not break.
- **Backups** now contain member data (names, answers with reasons, password hashes), because `pg_dump` covers
  the whole database.

## Login and security

- **Password:** scrypt (N=32768, r=8, p=1) with a random salt per password, at least 10 characters.
- **Session:** a random 256-bit token in the cookie `warriors_intern` (HttpOnly, Secure, SameSite=Lax, 180 days,
  "you stay signed in"). The database stores only its SHA-256. The cookie is set only after a login; anonymous
  visitors get none, also not on the login page.
- **One-time links:** random 256-bit token, valid 7 days, usable once. Redeeming sets the password and ends all
  other sessions of that member. A new link invalidates the open one.
- **Brake against guessing:** five wrong passwords per user name within 15 minutes block that name (30 per
  address). The counter lives in the memory of the web process and is empty after a restart. The address is taken
  from `CF-Connecting-IP` when present.
- **Forms (CSRF):** `web/src/middleware.ts` accepts a POST only when the `Origin` header names this site (`Host`,
  `X-Forwarded-Host` or `SITE_URL`). Astro's own check is switched off in `astro.config.mjs` because behind the
  tunnel it only sees the internal address. So `SITE_URL` has to be the public address.
- **Guard:** the same middleware redirects every request under `/intern` without a session to the login, and sets
  `Cache-Control: no-store` and `X-Robots-Tag: noindex` there.
- **Permissions** are checked on the server for every action (`isCoach`, `isAdmin`, `eventByKey`, `memberById`);
  hidden form fields are never trusted. "The last admin" and "the last seat" are decided in one locked statement.
- **Database:** the role `web` may read as before and additionally write the `intern_*` tables, nothing else
  (`WEB_WRITE_TABLES` in `sync/sync.mjs`).
- **Photos:** `/media/<id>` serves a roster photo to signed-in members even when it is not released for the public
  pages; such answers are marked `private`.

## Operations

1. **Deploy order.** The sync has to start once with the new `schema.sql` before the new web container answers
   requests; until then the public roster queries fail because they join `intern_members`. A normal deploy
   rebuilds both, so expect errors for a few seconds, or restart `sync` first.
2. **First admin.** `docs/first-admin.sql` creates one and prints a one-time token; the link is
   `<SITE_URL>/intern/einladung/<token>`. Everyone else is invited from the members page.
3. **Settings** (environment file on the server, all optional): `PLAYBOOK_URL` (link at the top of the list of
   events), `CMS_URL` (link to the CMS in the member sheet, for photo uploads), `CONTACT_EMAIL`.
4. **Datenschutz page.** The page in the CMS still says the site sets no cookies. `cms/bootstrap.mjs` holds a new
   draft text (internal area, session cookie, release of name, photo and statistics), but it never overwrites an
   existing page. The text has to be copied into the CMS by hand and checked by whoever is responsible.
5. **Lost password:** a coach or admin opens the member in the members list and creates a new link.

## How it was tested

Against the local stack, with a real browser (Playwright):

- 221 assertions over all flows: login and lockout, invitation and second use of a link, password rules, answers
  in list and detail view, coach entries, cancelled training, duties, rides including a full car and two people
  racing for the last seat, roles, removal, profile switches and their effect on `/team`, the player page and the
  box score, sign out, no cookie for anonymous visitors.
- 354 assertions attacking permissions: every route without a session, players and coaches posting actions above
  their role, other members' ids, unknown and past events, duties on away games and rides on home games, forms
  with a foreign or missing `Origin`.
- Every page and sheet compared with its canvas frame at 390 and 1440 px for player, coach and admin; no horizontal
  overflow at 11 widths.

The scripts are not part of this repo (they reset the `intern_*` tables and need the design files); Fred has them.

Not verified: photos for signed-in members (the local CMS has none), Safari, real phones, the behaviour behind
the Cloudflare tunnel (origin check, visitor address).

## Not built

- Passkeys, a confirmation after changing the password, reminders, own events (team evening, friendly game), a
  calendar link for internal events, an attendance list, a second team. The tables carry a `team_id`, so a second
  team does not need a rebuild of the data.
- Photo upload inside the internal area. The design shows "Hochladen" in the member sheet; here it is a link to
  the CMS (`CMS_URL`), because the website has no write access to the CMS.
