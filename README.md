<div align="center">

# Ishigaki (石垣)

### Slow real-time strategy in feudal Japan

[![SvelteKit](https://img.shields.io/badge/SvelteKit-2-FF3E00?logo=svelte&logoColor=white)](https://svelte.dev/docs/kit)
[![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-18-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org)
[![Drizzle ORM](https://img.shields.io/badge/Drizzle_ORM-0.45-C5F74F?logo=drizzle&logoColor=black)](https://orm.drizzle.team)
[![Node](https://img.shields.io/badge/Node-24-5FA04E?logo=nodedotjs&logoColor=white)](https://nodejs.org)

**A persistent, browser-based strategy game where players grow a single tiny hamlet — over
real, slow time — into a village, a castle town, a domain, and eventually a realm.**

[Overview](#overview) • [Status](#status) • [How it's built](#how-its-built) • [Running locally](#running-locally) • [Project layout](#project-layout) • [Vision](VISION.md)

</div>

<p align="center"><img src="docs/screenshot.png" alt="A settlement on the Ishigaki map" width="900"></p>

---

## Overview

It's map-driven and slow-real-time: a zoomable tile world, buildings and populations,
and timed actions that resolve over real-world hours. It draws inspiration from
[Lands of Lords](https://www.landsoflords.com/), then goes its own way.

The setting is **feudal Japan**. _Ishigaki_ — the fitted-stone base of a Japanese
castle — is what everything is built on top of.

---

## Status

Early, and **single-player on your own machine** — there is no hosted version and no account
to make. Stack (see [VISION.md](VISION.md)): **SvelteKit + PostgreSQL + Drizzle**, TypeScript
full-stack.

The economy loop runs end to end: order a building, watch a character walk to the tile and
raise it, feed the settlement, grow the population against its housing, staff a workshop that
turns inputs into outputs. Characters are individuals with stats, professions and skills, and
crews trade speed against quality.

The world is a **1728×1728 tile continent** (~35 km across, ~20 m a tile) that is _generated
rather than stored_ — a pure function of the seed, computed identically on the server and in
the browser, so the map costs a few kilobytes to serve however large it gets. Zoom runs from a
single tile to the whole continent, where the ground fades to parchment and what survives is
the marks on it.

Bodies **route** rather than travelling in straight lines — they walk around lakes, and onto
roads, because a road is simply a tile that is cheap to cross. A road's shape is derived from
its neighbours rather than chosen, so laying one beside another turns it into a corner or a
crossing on its own.

> **One database, one realm.** There is no login. The first request to the API creates a hamlet
> and three settlers, and every request after that gets the same realm. `npm run seed -- --wipe`
> deletes it. Treat worlds as disposable.

---

## How it's built

Built with Claude Code. Each epic runs its own QRSPI cycle (Question → Research → Spec/design →
Plan → Implement) with a human checkpoint at every step. [VISION.md](VISION.md#how-we-work) is
the parent artifact, and the epics are the [issues](https://github.com/kyle-shepard/ishigaki/issues).

---

## Running locally

### Prerequisites

- **Node 24+** — the seed script and tests run TypeScript directly, relying on native type
  stripping.
- **PostgreSQL** running on this machine.

### Database

On Windows, the whole database setup is:

```sh
winget install --id PostgreSQL.PostgreSQL.18
```

That registers an autostarting service on port 5432 with superuser `postgres`. Then create the
database the game uses:

```sh
psql -U postgres -h localhost -c "CREATE DATABASE ishigaki;"
```

### Run

```sh
npm install
cp .env.example .env          # then set DATABASE_URL (see .env.example for the local form)
npm run db:migrate            # applies migrations (creates the tables)
npm run seed                  # fills the global catalogs
npm run dev                   # serves at http://localhost:5173
```

Seeding is not optional: `ensurePlayer` throws rather than hand out a realm with no House and
no Barn in the catalog. `npm run map` prints the terrain the generator produces, coloured,
without touching the database — that is how the generator gets tuned.

For a production-shaped run instead of the dev server:

```sh
npm run build && npm start    # adapter-node, serves at http://localhost:3000
```

### Verify

Verify the full app → Drizzle → Postgres path:

```sh
curl http://localhost:5173/health
# → {"ok":true,"db":"connected","check":{"id":1,"note":"scaffold ok","createdAt":"..."}}
```

> **Secrets:** `.env` is gitignored and has never been committed. It holds one variable,
> `DATABASE_URL`, pointing at your local Postgres. There is no other environment to get
> wrong any more — the game was hosted on Vercel against a Neon database until
> 2026-08-24, and the most dangerous thing about that setup was that `npm run seed --wipe`
> destroyed whichever world `.env` happened to name.
>
> `npm run seed` on its own is **not destructive** — it upserts the catalog and leaves realms
> alone. `npm run seed -- --wipe` drops every realm and starts the world over.

### Scripts

| Command                           | What it does                                    |
| --------------------------------- | ----------------------------------------------- |
| `npm run check`                   | Type-check                                      |
| `npm run test`                    | Tests (`node --test`)                           |
| `npm run lint` / `npm run format` | Prettier, check / write                         |
| `npm run map`                     | Print the generated terrain, no database needed |
| `npm run db:generate`             | New migration from schema changes               |
| `npm run db:studio`               | Drizzle Studio                                  |

---

## Project layout

Standard SvelteKit. The convention that matters for growth (VISION decision #11 —
clean feature seams):

- `src/routes/` — pages and JSON API endpoints (`+server.ts`).
- `src/lib/server/` — server-only code (never shipped to the client). `db/` holds the
  Drizzle client and `schema.ts`.
- `src/lib/features/<feature>/` — **feature modules.** As game systems land (map,
  buildings, operations, characters), each gets its own folder here holding its schema,
  server logic, and UI — kept as a self-contained seam rather than spread across global
  folders. Created per feature when built, not pre-scaffolded.
- `drizzle/` — generated SQL migrations (committed).
