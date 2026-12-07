// Run: npm run village -- --pop 120
//
// Forges a grown realm so the upper half of the settlement ladder can actually be looked at.
// Growing one by playing takes months: `growth_per_hour` is 2 and flat, population is capped by
// summed housing, and every building is one order worked by crew drawn from idle bodies — so the
// top milestone (5,000 people) is ~104 real-world days plus ~1,250 hand-placed houses. This
// script writes that end state in about a second.
//
// **It is a fixture, not a save.** It wipes whatever realm is there (there is one — the game is
// single-player) and writes a village that is *legal* rather than *plausible*: valid tiles inside
// the reach, extractors only on their own deposits, nothing the schema rejects. It does not
// cluster housing, connect roads or put workshops near what they consume. Judge town-feel
// somewhere else.
//
// Why it talks to the running server instead of importing `ensurePlayer`: `world.server.ts`
// imports `$lib/server/db`, which imports `$env/dynamic/private` — Vite aliases that exist only
// inside SvelteKit — and `ensurePlayer` uses that module-level `db` rather than a passed `tx`, so
// no amount of handing it a connection would help. The baseline therefore comes from the real
// HTTP path (`POST /api/new-game`, then a `GET /api/world` whose `ensurePlayer` builds the
// hamlet), which is a *stronger* guarantee than an import: the opening realm is made by the same
// code every other first visit runs. `scripts/rules-check.ts` set this precedent.
//
// What is shared and what is not: the **rules** come from `world.ts` (`eligibleTypeIds`,
// `withinReach`, `reachFor`, `rollStats`, `pickName`) — pure, tested, and the single source of
// truth. The **SQL** is this script's own, because the writes in `world.server.ts` are welded to
// `resolveWorld`'s locals and extracting them would invent a parameter object for one caller. That
// division is safe because the two constraints that matter are the database's: `UNIQUE(x, y)` on
// `building` and the `character_tier` CHECK. Get either wrong and this fails loudly.
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { and, eq, sql } from 'drizzle-orm';
import {
	building,
	buildingType,
	character,
	gameConfig,
	reachMilestone,
	resource,
	settlement,
	stock,
	terrainType
} from '../src/lib/server/db/schema.ts';
import { eligibleTypeIds, reachFor, withinReach } from '../src/lib/features/world/world.ts';
import { terrainWindow } from '../src/lib/features/world/worldgen.ts';

// `character.speed` is `real NOT NULL` with no default, and `world.server.ts`'s `WALK_SPEED` is
// module-private in a file this script cannot import (see the header). So the literal is mirrored
// here, the same way `seed.ts` mirrors `STARTING_POPULATION` for the same reason. The post-commit
// check asserts every character in the realm shares one speed, which is what catches a drift
// between these two numbers.
const WALK_SPEED = 0.5;

// Pulled out because it is the one number that decides whether the fixture is usable: at this many
// days of food the realm sits still long enough to be poked at. Nobody is gathering (the script
// writes no operations), so this is a fuse, not an economy.
const FOOD_DAYS = 7;

// Which ground gets paved first *among tiles the same distance out* — `take` picks the nearest
// ring before it consults this. Hills yield nothing, so they are the cheapest place to put a
// building; meadow feeds people and forest is the only finite deposit in the game, so they are
// spent last. Legal either way — buildings don't block gathering — but there is no reason to
// concrete the food supply when bare hills are going spare.
const PAVE_ORDER = ['h', '.', 'f'];

const flag = (name: string): string | null => {
	const i = process.argv.indexOf(`--${name}`);
	return i === -1 ? null : (process.argv[i + 1] ?? null);
};

const popArg = flag('pop') ?? '120';
const POP = Number(popArg);
if (!Number.isInteger(POP) || POP < 1)
	throw new Error(`--pop must be a positive integer, got ${popArg}`);

const qualityArg = flag('quality');
const QUALITY = qualityArg === null ? null : Number(qualityArg);
if (QUALITY !== null && !(QUALITY > 0 && QUALITY <= 1))
	throw new Error(`--quality must be in (0, 1], got ${qualityArg}`);

// One env var rather than a flag, as `rules-check.ts` already does — nobody passes a different
// host locally, and a config for a value that never changes is not config.
const BASE = process.env.VILLAGE_URL ?? 'http://localhost:5173';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
const client = postgres(process.env.DATABASE_URL);
const db = drizzle(client);

const api = async (path: string, init?: RequestInit) => {
	let res: Response;
	try {
		res = await fetch(`${BASE}${path}`, init);
	} catch {
		throw new Error(`cannot reach ${BASE}${path} — start the dev server first: npm run dev`);
	}
	if (!res.ok) throw new Error(`${init?.method ?? 'GET'} ${path} → ${res.status}`);
	// `/api/new-game` answers 204 with no body at all.
	const text = await res.text();
	return text ? JSON.parse(text) : null;
};

// ─── 1. A baseline realm, from the real server ────────────────────────────────────────────────
//
// No cookie jar: `ensurePlayer` ignores the cookie entirely now that the game is single-player
// ("whoever asks gets it"), so carrying one buys nothing. Two bare calls.
console.log(`seeding a village of ${POP} via ${BASE}`);
console.log('close any open game tab first — the wipe takes no lock, so a heartbeat can race it');
await api('/api/new-game', { method: 'POST' });
await api('/api/world');

// ─── 2. The scale-up, in one locked transaction ───────────────────────────────────────────────
//
// The lock is `resolveWorld`'s own: it takes this row `FOR UPDATE` before doing anything, so
// holding it here means no heartbeat can resolve a half-built village. The cost is that every
// `GET /api/world` blocks until this commits, which at --pop 5000 is seconds, not milliseconds.
console.log('holding the realm lock — the dev server will block until this commits');

const summary = await db.transaction(async (tx) => {
	// The player is read off the locked row, never taken from the HTTP response above: that is the
	// race the lock exists to close, and `ensurePlayer` distrusts ids for the same reason. Zero rows
	// is not an error in Postgres — it locks nothing and returns nothing — so it is checked.
	const [home] = await tx
		.select({
			id: settlement.id,
			playerId: settlement.playerId,
			x: settlement.x,
			y: settlement.y
		})
		.from(settlement)
		.orderBy(settlement.id)
		.limit(1)
		.for('update');
	if (!home) throw new Error('no realm to scale up — the baseline GET /api/world created nothing');
	const playerId = home.playerId;

	// ── The tuning rows. Read, never hardcoded: these are content the project deliberately keeps
	// editable against a live world (VISION #10), so a copy here would be a second source of truth
	// that rots the moment anyone retunes the real one.
	const [cfg] = await tx.select().from(gameConfig);
	if (!cfg) throw new Error('game_config is empty — run npm run seed');

	const milestones = await tx
		.select({ population: reachMilestone.population, radius: reachMilestone.radius })
		.from(reachMilestone);
	if (milestones.length === 0) throw new Error('reach_milestone is empty — run npm run seed');

	const types = await tx.select().from(buildingType);
	const byName = new Map(types.map((t) => [t.displayName, t]));
	const resources = await tx.select().from(resource);
	const terrains = await tx.select().from(terrainType);
	const terrainByChar = new Map(
		terrains.filter((t) => t.char !== null).map((t) => [t.char as string, t])
	);

	const food = resources.find((r) => r.isSustenance);
	if (!food) throw new Error('no resource is marked is_sustenance — run npm run seed');

	const need = (name: string) => {
		const t = byName.get(name);
		if (!t) throw new Error(`building type "${name}" is missing — run npm run seed`);
		return t;
	};
	const house = need('House');
	const market = need('Marketplace');

	// What the baseline already provided. Counted, not assumed, so this survives a change to
	// `ensurePlayer`'s opening hamlet.
	const [{ have }] = await tx
		.select({ have: sql<number>`count(*)::int` })
		.from(character)
		.where(eq(character.playerId, playerId));
	if (POP < have)
		throw new Error(`--pop ${POP} is below the realm's existing population of ${have}`);

	// The same query `resolveWorld` runs to find the housing ceiling.
	const [{ cap }] = await tx
		.select({ cap: sql<number>`coalesce(sum(${buildingType.housingCapacity}), 0)::int` })
		.from(building)
		.innerJoin(buildingType, eq(building.buildingTypeId, buildingType.id))
		.where(eq(building.playerId, playerId));

	// ── The reach. Centred on the Marketplace, which is what `reachOf` uses — not the settlement
	// row's own x/y. They coincide in a fresh realm and need not in general.
	const [centre] = await tx
		.select({ x: building.x, y: building.y })
		.from(building)
		.where(and(eq(building.playerId, playerId), eq(building.buildingTypeId, market.id)))
		.limit(1);
	if (!centre) throw new Error('the realm has no Marketplace — nothing to centre a reach on');

	const radius = reachFor(POP, milestones);
	// This has to happen before the tile pool is built, for a mundane reason worth writing down so
	// nobody reorders it: the pool's own `withinReach` filter needs the number. (The server would
	// not object either way — nothing on the read path checks a building against reach or terrain;
	// those gates live in `planBuild` and `assignWorker`, which this script bypasses. The ratchet in
	// `resolveWorld` is `GREATEST`, so it recomputes this same value and changes nothing.)
	await tx.update(settlement).set({ reachRadius: radius }).where(eq(settlement.id, home.id));

	// ── The tile pool. One bulk terrain read over the bounding box, filtered to the disc, grouped
	// by terrain char. Taking tiles in scan order is already deterministic and already legal, and
	// legal-only placement gives nothing to randomise — so there is no shuffle here.
	const x0 = centre.x - radius;
	const y0 = centre.y - radius;
	const size = 2 * radius + 1;
	const rows = terrainWindow(x0, y0, size);

	const occupied = new Set(
		(await tx.select({ x: building.x, y: building.y }).from(building)).map((b) => `${b.x},${b.y}`)
	);

	const buckets = new Map<string, { x: number; y: number }[]>();
	for (let dy = 0; dy < size; dy++) {
		for (let dx = 0; dx < size; dx++) {
			const x = x0 + dx;
			const y = y0 + dy;
			if (!withinReach(x, y, { x: centre.x, y: centre.y, radius })) continue;
			if (occupied.has(`${x},${y}`)) continue;
			const char = rows[dy][dx];
			// `terrainWindow` returns ' ' outside the grid, which is no terrain at all. Any char
			// without a `terrain_type` row is dropped here so it can never reach `eligibleTypeIds`.
			if (!terrainByChar.has(char)) continue;
			const bucket = buckets.get(char);
			if (bucket) bucket.push({ x, y });
			else buckets.set(char, [{ x, y }]);
		}
	}

	// Farthest first, so `take`'s `pop()` hands back the tile nearest the marketplace. Scan order
	// put a village on the rim of its own reach: legal, every tile in range, and nothing a player
	// would recognise as a village.
	const ring = (t: { x: number; y: number }) =>
		Math.round(Math.hypot(t.x - centre.x, t.y - centre.y));
	for (const bucket of buckets.values()) bucket.sort((a, b) => ring(b) - ring(a));

	// Which building types each terrain admits — computed once per char rather than per placement,
	// since there are at most eight chars and potentially thousands of buildings.
	const eligibleByChar = new Map(
		[...terrainByChar].map(([char, t]) => [char, new Set(eligibleTypeIds(t, types, resources))])
	);

	const placements: {
		playerId: number;
		buildingTypeId: number;
		x: number;
		y: number;
		quality: number | null;
	}[] = [];
	const take = (typeId: number, typeName: string, order: string[]) => {
		// Nearest ring wins; `order` only breaks ties inside one. Draining a whole terrain bucket
		// before starting the next made the village follow whichever seam of hills ran past it,
		// so distance has to be the first key and the paving preference the second.
		let pick: string | null = null;
		for (const char of order) {
			if (!eligibleByChar.get(char)?.has(typeId)) continue;
			const head = buckets.get(char)?.at(-1);
			if (!head) continue;
			const best = pick === null ? null : buckets.get(pick)!.at(-1)!;
			if (best === null || ring(head) < ring(best)) pick = char;
		}
		if (pick !== null) {
			const tile = buckets.get(pick)!.pop()!;
			placements.push({ playerId, buildingTypeId: typeId, x: tile.x, y: tile.y, quality: QUALITY });
			return tile;
		}
		// Never a partial village: a realm at population N with housing for half of it is a state
		// the game could not have produced, and it would stay invisible until something starved.
		const free = order.map((c) => `${c}:${buckets.get(c)?.length ?? 0}`).join(' ');
		throw new Error(
			`out of legal ground for a ${typeName} inside radius ${radius} (free tiles — ${free}). ` +
				`Lower --pop, or the start position needs more buildable terrain.`
		);
	};

	// ── Housing. One house of slack past the target, because `population()` accrues growth only
	// while `capacity - pop > 0`: landing exactly on N leaves a realm that can never grow, only
	// shrink, and the default --pop would have landed there precisely.
	const target = POP + house.housingCapacity;
	let housing = cap;
	while (housing < target) {
		take(house.id, 'House', PAVE_ORDER);
		housing += house.housingCapacity;
	}

	if (placements.length > 0) {
		for (let i = 0; i < placements.length; i += 1000)
			await tx.insert(building).values(placements.slice(i, i + 1000));
	}

	// ── The people. Population *is* this row count — `settlement` has no population column, and
	// `resolveWorld` reads `count(*)` here — so N people is N rows.
	const settlers = Array.from({ length: POP - have }, () => ({
		playerId,
		x: home.x,
		y: home.y,
		speed: WALK_SPEED
	}));
	for (let i = 0; i < settlers.length; i += 1000)
		await tx.insert(character).values(settlers.slice(i, i + 1000));

	// ── Food. A week's drain at this population, from the live per-capita rate.
	const foodQuantity = Math.ceil(POP * cfg.foodPerCapitaHour * 24 * FOOD_DAYS);
	await tx
		.update(stock)
		.set({ quantity: foodQuantity })
		.where(and(eq(stock.settlementId, home.id), eq(stock.resourceId, food.id)));

	// ── The clock anchor. `clock_timestamp()`, not `now()`: Postgres freezes `now()` at transaction
	// start — `resolveWorld` depends on that — which would leave this anchor stale by however long
	// the scale-up took, and the first read would then integrate growth across the gap.
	await tx
		.update(settlement)
		.set({ populationAsOf: sql`clock_timestamp()`, populationAccrued: 0 })
		.where(eq(settlement.id, home.id));

	return {
		centre,
		radius,
		placed: placements.length,
		housing,
		foodQuantity,
		foodDays: FOOD_DAYS
	};
});

await client.end();

// ─── 3. Prove it, against the running server ──────────────────────────────────────────────────
//
// `WorldLive` ships no population field — `readWorldLive` computes one internally and keeps it —
// so the people are counted off the characters array, which is the same thing by definition.
const world = await api('/api/world');
if (world.characters.length !== POP)
	throw new Error(`seeded ${POP} but GET /api/world reports ${world.characters.length} characters`);

const speeds = new Set<number>(world.characters.map((c: { speed: number }) => c.speed));
if (speeds.size !== 1)
	throw new Error(
		`characters disagree about speed (${[...speeds].join(', ')}) — WALK_SPEED has drifted from world.server.ts`
	);

console.log(
	[
		``,
		`village seeded`,
		`  centre      (${summary.centre.x}, ${summary.centre.y}), reach radius ${summary.radius}`,
		`  population  ${world.characters.length}`,
		`  housing     ${summary.housing}`,
		`  buildings   ${world.buildings.length} (${summary.placed} placed by this run)`,
		`  food        ${summary.foodQuantity} (≈${summary.foodDays} days at this population — nobody is gathering)`,
		``
	].join('\n')
);
