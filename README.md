# Ishigaki (石垣)

A persistent, browser-based strategy game where players grow a single tiny hamlet —
over real, slow time — into a village, a castle town, a domain, and eventually a realm.

It's map-driven and slow-real-time: a zoomable tile world, buildings and populations,
and timed actions that resolve over real-world hours. It draws inspiration from
[Lands of Lords](https://www.landsoflords.com/), then goes its own way.

The setting is **feudal Japan**. _Ishigaki_ — the fitted-stone base of a Japanese
castle — is what everything is built on top of.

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

> **Your realm lives in a cookie.** There is no login. A cookie holds a player id, and your
> first request to the API creates a hamlet and three settlers. Clear the cookie and the realm
> is gone; so is it when the database is reseeded. Treat worlds as disposable.

## Running locally

Prereqs: **Node 24+** (the seed script and tests run TypeScript directly, relying on native
type stripping) and **PostgreSQL** running on this machine.

On Windows, the whole database setup is:

```sh
winget install --id PostgreSQL.PostgreSQL.18
```

That registers an autostarting service on port 5432 with superuser `postgres`. Then create the
database the game uses:

```sh
psql -U postgres -h localhost -c "CREATE DATABASE ishigaki;"
```

And bring the game up:

```sh
npm install
cp .env.example .env          # then set DATABASE_URL (see .env.example for the local form)
npm run db:migrate            # applies migrations (creates the tables)
npm run seed                  # fills the global catalogs and the start positions
npm run dev                   # serves at http://localhost:5173
```

Seeding is not optional: `ensurePlayer` throws rather than hand out a realm with no House and
no Barn in the catalog. `npm run map` prints the terrain the generator produces, coloured,
without touching the database — that is how the generator gets tuned.

For a production-shaped run instead of the dev server:

```sh
npm run build && npm start    # adapter-node, serves at http://localhost:3000
```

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

Useful scripts: `npm run check` (type-check), `npm run test` (node --test), `npm run format` /
`npm run lint` (prettier), `npm run db:generate` (new migration from schema changes),
`npm run db:studio` (Drizzle Studio).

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
