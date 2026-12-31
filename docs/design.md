# Design: how the site follows the design system

The look of the site comes from a design system and a design canvas made in Claude Design ("TG Bad Waldsee
Warriors"). Fred maintains both and shares the links on request; they are not linked here because this repo is
public. This page explains how the two connect to the code, so a design change can be followed into the site.

## The three places

| Place | What it holds | Who changes it |
|---|---|---|
| Design system | Tokens (colours, spacing, sizes), text styles, components. One stylesheet, `components/bundle.css`, holds all of it. A README per component says where and how it is used. | Fred |
| Design canvas | Every page as a frame at 1440 px and 390 px, built only from the classes of that stylesheet. Shared parts (header, footer, game tile, player card) are components the pages import. | Fred |
| This repo | `web/src/styles/warriors.css` is a **verbatim copy** of `bundle.css`. The Astro pages use the same markup and class names as the canvas frames, filled with real data. | whoever implements |

The order for any style change is: design system first, then the copy in the canvas, then the copy here. Never edit
`warriors.css` by hand; replace the whole file with the new `bundle.css`.

## Files in `web/`

- `src/styles/warriors.css`: the copy. Class names equal the token names (`--ground`, `--space-24`, `.h1`, `.meta`,
  `.next`, `.pcard`, ...). Responsive behaviour is a container query on `.page`, not media queries.
- `src/styles/site.css`: everything the design system does not provide. Today that is:
  - the self-hosted font (Archivo with width and weight axes, package `@fontsource-variable/archivo`),
  - styles for editor HTML from the CMS (`.prose`: Impressum, Datenschutz, news, player bio),
  - a skip link, the sticky footer, the hidden icon in the menu button,
  - rules for widths between 390 and 1440 px (see "Known gaps"),
  - hyphenation for long real names,
  - small rules for the internal area (form button in the menu, locked page behind a sheet).
- `src/layouts/Base.astro`: page shell with header and footer inside one `.page` container.
- `src/components/`: `Header`, `Footer`, `NextGame` (game tile, sizes normal and xl), `PlayerCard`, `LeagueTable`,
  `BoxScore`. Each mirrors the component of the same name in the design system.

## Pages and their frames

| Route | Canvas frame |
|---|---|
| `/` | Start (home and away variant of the next game) |
| `/team` | Team |
| `/team/<slug>`, `/team/nr-<number>` | Spieler (with and without name and photo) |
| `/spiele`, `/spiele?ansicht=tabelle` | Spiele, Spiele Tabelle |
| `/spiele/<id>` | Spiel vor dem Spiel, Spiel nach dem Spiel (home and away) |
| `/mitmachen` | Mitmachen |
| `/intern/...` | the frames of the canvas page "Dashboard" (see `docs/internal-area.md`) |

`/impressum`, `/datenschutz`, `/news` and the 404 page have no frame; they use the text styles of the system.

## What differs from the old site

- Navigation is Team, Spiele, Mitmachen. News is not linked any more (the content concept leaves it out); the
  routes `/news` and `/news/<slug>` and the CMS collection still work.
- `/spielplan` and `/tabelle` redirect to `/spiele` (301).
- Every published player has a card with number and position. Name, photo, clip and statistics need a release.
  Without one the player page is `/team/nr-<number>`, so a name never appears in an address.
- New: CMS collection `partners` for the logo ticker, calendar feed `/kalender.ics`.

## How a page was checked against its frame

Each frame is rendered with the real runtime of the canvas next to the page of the local stack at the same width.
A script then compares, selector by selector, the box (position, width, height) and the computed styles (font size,
weight, width, line height, colour, padding, gap). Differences are accepted only where the data differs (another
opponent, home instead of away, no photo). A second script loads every page at 15 widths from 320 to 1920 px and
reports horizontal page scroll and clipped text. Both scripts live with the design documents, not in this repo.

## Known gaps

- **Widths between 390 and 1440 px are not designed.** The canvas has two widths. `site.css` keeps content inside
  its box in between: the `h1` scales with the page from 761 to 1439 px (otherwise "Warriors" runs into the game
  tile on a laptop), below 390 px it shrinks, and the two-column sections on Mitmachen stack below 1040 px. These
  rules should move into the design system once the widths are designed.
- **Club name above the team name** on the start page has regular weight by a single rule in `site.css`; the
  design system has no text style for it yet.
- **Game tile with a long opponent:** the opponent moves below "vs." or "bei" before its name wraps. If the name
  does not fit on one line even alone, the tile has three lines.
- **Tickers** (roster, partners) stop on hover, on focus and with reduced motion. A visible pause button
  (WCAG 2.2.2) is not designed and not built.
- **Placeholders that need real content:** partners (CMS), recipient of the "Partner werden" mails
  (`CONTACT_EMAIL`), date of the streetball tournament (fixed text in `mitmachen.astro`), roster details and photos.
