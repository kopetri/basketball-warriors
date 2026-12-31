# TG Bad Waldsee Warriors website

Team website at https://warriors.hartwig-bw.de, with its CMS at https://warriors-cms.hartwig-bw.de (behind Cloudflare Access).
Background and decisions: `docs/research.md` (DBB API) and `docs/architecture.md` (CMS, containers, network).

| Folder | What |
|---|---|
| `sync/` | Mirrors the basketball-bund.net API into Postgres every hour (`dbb_*` tables) |
| `web/` | Astro site, server-rendered from Postgres (read-only role `web`) |
| `cms/bootstrap.mjs` | One-time Directus setup: collections `players`, `news`, `pages`, `partners`, relations, legal page drafts |
| `infra/cloudflared/` | Shared Cloudflare Tunnel of the NAS (separate project) |
| `infra/deployer/` | Pulls `main` from GitHub every 5 min and deploys signed commits (separate project) |
| `tools/player-clip/` | Player intro clip from one photo via Replicate: start/end frames, dark backdrop, video. Guide: `tools/player-clip/README.md` |

## Tests

```sh
node --test sync/map.test.mjs
```

## Deploy to the NAS

The NAS runs the stack from `/volume1/docker/warriors`, a Git checkout of `main`. `.env` and `data/` exist only there,
untracked, never in this repo.

**Branches:** work happens on `develop` (never deployed). **Deploying = merging into `main`**, with the "Merge" button of a
pull request `develop` → `main`, or by the owner pushing signed commits to `main`.

Within 5 minutes the deployer on the NAS fetches `main`, checks the signature of the newest commit, checks it out and
runs `docker compose up -d --build`. Accepted signatures (trust lists live only on the NAS, in `/volume1/docker/deployer`):
- GitHub's web-flow key (`github-web-flow.gpg`): merges made on github.com
- SSH keys in `allowed_signers`: the owner's own commits (signed automatically: `commit.gpgsign`, key set in
  `git config user.signingkey`). A new key must be added there before it can push to `main`, see below

Commits pushed straight to `main` from anyone else's machine are refused and logged.

```sh
ssh nas 'sudo docker logs -f deployer-deployer-1'      # deploy log
ssh nas 'sudo docker restart deployer-deployer-1'      # retry a failed deploy now
```

A failed deploy is not retried until there is a new commit on `main` or the deployer is restarted.

**Undoing a deploy:** use "Revert" on the merged pull request on GitHub and merge the revert into `main`. It deploys like any
other change. Database changes are not undone (see Backups).

Changes to `infra/deployer/` or `infra/cloudflared/` are not applied by the deployer. Once they are on `main`, run on the NAS:

```sh
# deployer
sudo docker compose -f /volume1/docker/warriors/infra/deployer/compose.yaml up -d --build
# tunnel: runs from its own folder; website and CMS are unreachable for a moment
sudo cp /volume1/docker/warriors/infra/cloudflared/docker-compose.yml /volume1/docker/cloudflared/
sudo docker compose -f /volume1/docker/cloudflared/docker-compose.yml up -d
```

To allow another signing key, add a line `<email> namespaces="git" <public key>` to
`/volume1/docker/deployer/allowed_signers` on the NAS.

The bootstrap logs in with `DIRECTUS_ADMIN_PASSWORD` from `.env` (called `ADMIN_PASSWORD` inside the container). After the admin password is changed in Directus, a re-run needs
the current password passed in with `-e ADMIN_PASSWORD=...`.

First deploy only: create `data/postgres` (owner uid 70, mode 700), `data/backups` (owner uid 70) and `data/uploads` (owner
uid 1000) without Synology ACLs (`synoacltool -del`). Otherwise Postgres fails with `mkdir: can't create directory '/var/lib/postgresql/18/'`.
After the first sync run (the CMS relations need the `dbb_*` tables):

```sh
ssh nas 'cd /volume1/docker/warriors && sudo docker compose exec -T cms node --input-type=module -' < cms/bootstrap.mjs
ssh nas 'cd /volume1/docker/warriors && sudo docker compose restart sync'   # grants the web role read access to the new tables
```

Logs: `ssh nas 'cd /volume1/docker/warriors && sudo docker compose logs -f sync'`

## Backups

The `backup` service writes `data/backups/warriors-YYYY-MM-DD.dump` at start and nightly at 03:30, and keeps 14 days.
These dumps sit on the same NAS. Copy `data/backups` and `data/uploads` (photos) off the NAS as well, e.g. with Hyper Backup.
Keep a copy of `.env` in a safe place too: it is in neither the dumps nor Git.

Restarting the `backup` service overwrites today's dump. Copy that file first if you may still need it.

Restore (replaces the current database content):

```sh
ssh nas 'cd /volume1/docker/warriors && sudo docker compose stop cms sync web \
  && sudo docker compose exec -T backup cat /backups/warriors-YYYY-MM-DD.dump \
   | sudo docker compose exec -T db pg_restore -U warriors -d warriors --clean --if-exists \
  && sudo docker compose start cms sync web'
```

If the restore reports an error, `cms`, `sync` and `web` stay stopped. Check the error, then start them with the last command.

## Internal area

`/intern` is the team's own area: members answer trainings and games, share rides to away games and take home game
duties. Coaches and admins see all answers, invite members and remove them.
Roles, routes, tables, security and operations in detail: `docs/internal-area.md`.

- **Data.** Tables `intern_*` in `sync/schema.sql`. The sync creates them at start and lets the database role `web`
  write them (and only them). No member data is in this repo.
- **Login.** User name and password (scrypt), sessions in the database, one cookie (`warriors_intern`, HttpOnly) that
  is set only after a login. No mail is sent: a coach or admin creates a one-time link (valid 7 days) and passes it on;
  the same kind of link resets a forgotten password. The login name is chosen when inviting (left empty, it is
  derived from the first name); members change their password in the profile, which ends their other sessions.
  Forms are accepted only from the site's own origin (`web/src/middleware.ts`), so `SITE_URL` has to match the
  public address.
- **Roster.** A member belongs to the CMS player with the same jersey number. The member's three profile switches
  (name, photo, statistics) decide what the public pages show; players without a member account fall back to the
  `consent` flag in the CMS. Photos are still uploaded in the CMS.
- **Optional settings** in the environment file on the server: `PLAYBOOK_URL` (link on the list of events), `CMS_URL`
  (link to the CMS for photo uploads, shown to admins), `CONTACT_EMAIL` (recipient of the "Partner werden" mails).
- **First admin.** There is no sign-up. Create the first admin by hand with the statement in
  `docs/first-admin.sql` (run it with `psql` inside the `db` container); it prints a one-time token, the link is
  `<SITE_URL>/intern/einladung/<token>`.

## Local development

Same compose file, with a local env file and localhost ports (`compose.local.yaml` publishes `127.0.0.1:4321` and `:8055`):

```sh
docker network create tunnel   # once
docker compose --env-file .env.local-test -p warriors-local -f compose.yaml -f compose.local.yaml up -d --build
```
