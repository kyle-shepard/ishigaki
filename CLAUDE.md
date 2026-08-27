# Ishigaki — project guide

## What this is

A persistent, **single-player**, browser-based web game that runs on your own machine. You start
with a tiny
hamlet and grow it — slowly, over real-world time — up a ladder of settlement and
political scale. The game runs continuously; there is no "match." Progress accrues
whether or not the tab is open, and the world is yours and player-shaped.

**Single-player and local, decided 2026-08-24.** Multiplayer was built and then deliberately
unwound — see "Decisions already made". The shared-world machinery (scattered starts, an
opening-claim protocol, a hosted deploy) is deleted rather than dormant, because the game is not
fun yet and nothing about being fun needs a second player.

**Design north star:** [Lands of Lords](https://www.landsoflords.com/). The initial
goal is to reproduce its feel — a map/tile-driven feudal MMO with a slow real-time
economy and player-run politics — closely enough to be a recognizable clone, then
diverge deliberately from there. When a mechanic is undecided, "what would Lands of
Lords do?" is a reasonable default question, not a mandate.

**Setting:** feudal Japan is the _eventual_ skin, applied later as a data swap over
display-name columns (see [VISION.md](VISION.md)). For the current build phase, code and
docs use **neutral English domain terms**, with medieval-European framing as the interim
placeholder where flavor is needed. _Ishigaki_ (石垣) — the fitted-stone foundation of a
Japanese castle — remains the project's name and motif.

## Ubiquitous language

**Code vocabulary is neutral English** — Settlement, Building, Population, Character,
Skill, Resource, Tile — medieval-European where interim flavor helps. The Japanese terms
below are **not** the current code vocabulary; they are the **future reskin dataset**,
swapped 1:1 over display-name columns when we choose to flip the setting (per VISION.md).
Do **not** name code identifiers in Japanese now.

| Concept                                     | Reskin term                                                   | Notes                                                                |
| ------------------------------------------- | ------------------------------------------------------------- | -------------------------------------------------------------------- |
| The stone-wall foundation / the game itself | 石垣 _ishigaki_                                               | Castle base wall                                                     |
| Settlement ladder (small → large)           | _mura_ (village) → _machi_ (town) → _jōkamachi_ (castle town) | Growth stages                                                        |
| Feudal domain / fief                        | _han_ (藩)                                                    | Player's realm once large enough                                     |
| Province                                    | _kuni_ (国)                                                   | Region grouping domains                                              |
| Great lord / ruler                          | _daimyō_ (大名)                                               | Top-tier player title                                                |
| Warrior / retainer class                    | _samurai_ / _bushi_                                           | Military population                                                  |
| Peasant / common labor                      | _heimin_ / _hyakushō_                                         | Economic population                                                  |
| Rice as core resource/currency              | _koku_ (石)                                                   | Historical unit of land yield — note it's the same 石 as in ishigaki |

The resource model is settled (see the schema); settlement scale and the title ladder are not — see
"Open decisions" below.

## Public repo hygiene

This repo is headed for **public release**. Keep everything that ships — commit messages,
code comments, doc prose, branch names, PR text — free of personal information (real
names, emails, internal paths, employer/client references) and secrets. Write it as if a
stranger will read it, because they will. Secrets live in gitignored `.env` files, never
in tracked code or history; rotate any dev credential before going public.

## How we work here

This project follows the QRSPI flow (see `C:\dev\victorylive\qrspi-flow.md`):
**Q**uestion → **R**esearch → **S**pec/design → **P**lan → **I**mplement, each with a
human checkpoint. Claude does the volume; the human owns the decisions. Artifacts
(tickets, designs, plans) live on the GitHub issue for this repo, not as doc sprawl.

Close the loop: never ship code you haven't watched run. Build → run → look → fix until
the real output proves it works, then report what was actually observed.

## History: the egress emergency, and why the read path looks like it does

**This is no longer a live constraint — the game runs on a local PostgreSQL service and there is
no metered network between the app and its database.** It is kept because it explains the shape of
the read path, and because the shape is worth keeping on its own merits: everything below made the
game faster, not merely cheaper.

**What happened.** The binding resource used to be Neon's network transfer, not compute or
storage. In July 2026 a read-heavy epic put **8.44 GB through a 5 GB allowance** and the project
was suspended mid-work, while compute sat at 23 of 100 CU-hours. Every `/api/world` read was
pulling 28,583 rows — the 16,384-tile grid plus its 12,199-row join to resources — ~1.3 MB per
request to deliver ~6 KB to the browser, ~156 MB/hour per idle open tab.

**Fixed, and then fixed harder.** Three changes retired it, in order:

1. **Content-versioned static payload** ([#21](https://github.com/kyle-shepard/ishigaki/issues/21)
   architecture A) — terrain and the catalogs never change between seeds, so they are served from
   `/api/world/static/[version]` under an immutable cache, keyed on a **content-derived
   `world_version`** (a hash of `WORLD_SEED`, `GRID_SIZE` and `worldgen.ts`'s own source — never a
   timestamp, because `vercel-build` runs the seed on every deploy). The heartbeat also pauses on
   `document.hidden`.
2. **Terrain stopped being rows.** It is a pure function of the seed, generated in-process and
   trusted only once its hash matches `game_config.terrain_hash`. The `tile` table is **deleted**.
3. **Terrain stopped being shipped.** The generator runs in the browser too, so the client builds
   the grid itself. The static payload is **4,786 bytes** for a 47.8M-tile world, measured on
   production.

A cold `/api/world` went from 67 s / 5,178,273 rows / 238 MB to **2.5 s / ~110 rows / ~0**. A
heartbeat is **2,158 bytes**. `npm run seed` went from two minutes to about six seconds.

What survives the move to local:

- **The read path is still the read path.** Everything read per request — buildings, settlements,
  characters, operations, stock — scales with how much the world holds, and `buildings` and
  `settlements` are full reads, not viewport-scoped. Over a loopback socket that is latency
  rather than money, but it is the same query and it is still the next thing to cull.
- **`npm run egress` is retired as a ritual.** It reads `pg_stat_statements`, which a stock local
  Postgres does not preload, and the number it prices was a Neon bill. Kept, not deleted: it is
  the right tool again the day any of this is hosted. Do not report it per-turn any more.

**Ceilings, current.** `route()` searches a window around the journey rather than allocating
`gridSize²` buffers, and the overview bitmap is a fixed 1024² regardless of world size, so neither
scales with world area any more. What is left is CPU, not egress: the coarse hydrology grid is built
eagerly at import (server _and_ browser), and building the overview bitmap samples the generator
1,048,576 times. Both are paid once per process per world version, and both scale with world area —
so a world much larger than this one needs the terrain artifact chunked, which is where
[#21](https://github.com/kyle-shepard/ishigaki/issues/21)'s architecture C would come back.

**And that CPU is why the world is 512², not 6912².** Measured across the two shrinks, 6912 → 1728
→ 512: generator import 1,276 → 153 → 36 ms, the start search 26.4 s → 1.8 s → 129 ms. World area
buys nothing while the focus is one city, and it is paid on every restart and every seed. The
generator is scale-invariant — every continental wavelength is a fraction of `GRID_SIZE` rather
than an absolute tile count — so any of those sizes is one constant, not a retuning pass.

## Decisions already made

Don't reopen these casually — each is load-bearing and most have code shaped around them.

- **Tech stack** — TypeScript, SvelteKit (Svelte 5 runes), PostgreSQL via Drizzle. No real-time
  transport: the client polls `GET /api/world` on a heartbeat that pauses on `document.hidden`.
- **It runs locally, and only locally** (2026-08-24). A native PostgreSQL 18 Windows service on
  `localhost:5432`, database `ishigaki`; `npm run dev` for the game, `npm run build && npm start`
  for the adapter-node production server. Vercel and Neon are gone. Nothing in the app was
  platform-specific — the DB layer is plain postgres-js over `DATABASE_URL` and the adapter was
  one import — which is why unhosting it cost a config change rather than a port.
- **World model** — a dense tile grid, ~20 m a tile, generated as a pure function of the seed and
  stored nowhere. `GRID_SIZE` is 512² — one city and the country it can see. Size is deliberately
  _not_ load-bearing: the generator is scale-invariant, and 6912² is the continent it could grow
  back into if this ever becomes a world of many realms.
- **Single-player, one realm** (2026-08-24). `ensurePlayer` returns the one realm in the database
  rather than minting a world per cookie. `start_position`, its atomic claim, and the start
  packer are deleted: the opening is `start()`, a pure function of the seed, computed the same way
  on every call. The cookie survives doing one small job — deciding whether a fresh world is
  announced as a reset or as a first visit. `player_id` stays on every table, because it is the
  ownership spine, not a multiplayer feature; there is simply one row.
- **The city is dense, not large** (2026-08-24). Mature reach is radius 64 and the ladder tops out
  at 5,000 people, replacing radius 138 and 1,000. A hundred buildings inside radius 138 covered
  0.2% of the ground and read as a hamlet in an exclusion zone. Tile size stays 20 m — see
  [#25](https://github.com/kyle-shepard/ishigaki/issues/25) and `MATURE_REACH_RADIUS`'s own note.
- **Time model** — no ticks. Everything is **integrated on read** from a stored timestamp, which is
  why a week away equals a hundred visits and why the economy can run slowly without a scheduler.
- **Persistence & concurrency** — Postgres, with the settlement row locked for the duration of a
  world resolve. That lock stays and is not vestigial: one player still has several tabs and a
  heartbeat, and two resolves of the same settlement must not interleave. The `FOR UPDATE SKIP
LOCKED` that let two _visitors_ race for the same opening is gone with the opening table.
- **Testing** — `node --test`, no framework. Pure functions carry the arithmetic so the slow
  mechanics can be pinned without playing them.

## Open decisions (not yet made)

Deliberately unresolved. Don't assume an answer — raise them for the human.

- **Settlement & title ladder** — reach radius steps at population milestones today; the stages
  from hamlet to realm and their thresholds are not settled.
- **Whether multiplayer ever comes back** — vassalage, alliances, war, player governance. The
  code for sharing a world is deleted, not parked, and rebuilding it is a deliberate choice
  someone makes later rather than a thing quietly kept warm. See "Where the focus is" below.
- **Tile size and the population ceiling** —
  [#25](https://github.com/kyle-shepard/ishigaki/issues/25), partly answered on 2026-08-24 and
  still open. The reach shrank and the ceiling rose, which is the density fix that does not
  multiply the tile count; whether 5,000 people is the right ceiling, and whether a sub-20 m tile
  is worth its cost, are still game-feel calls nobody has played against.

## Where the focus is

**The single-city loop, until it is fun.** The map is finished for that purpose — it costs nearly
nothing to serve, fades to parchment when you pull back, and names the place on it. Everything
multiplayer-shaped is now _deleted_ rather than parked: politics, borders, heraldry, accounts and
session lifetime were closed unbuilt, and on 2026-08-24 the shared-world code that had already
shipped was unwound too, along with the hosting. There is nothing to be political about yet, and
keeping the machinery warm was costing reading time on every file it touched.

The open question is not "how does the world scale" — it is **"is there a decision worth making
on any given turn."** Today there is one need (food) and therefore one right answer. That is the
thing to fix. See VISION's village ladder, and prefer tickets that change what a player _does_
over tickets that change what the world _is_.

## Repo

- GitHub: https://github.com/kyle-shepard/ishigaki
- Default branch: `main`
