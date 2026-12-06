// Client-safe: shared constants, wire types, and the position math. No db imports.

// 512×512 — one city and the country it can see, not a continent. 262,144 tiles, ~10 km across.
//
// **The world is sized to the game now, and the game is one city.** A single realm's mature reach
// is radius 64 (MATURE_REACH_RADIUS below), so this holds it about twenty times over by area: room to walk
// somewhere, room for the reach to grow into, and nothing paid for ground no one will ever stand on.
// The costs that made a big world expensive — the coarse hydrology grid built eagerly at import on
// server *and* browser, and the start sweep — both scale with area, and at this size both are
// effectively free.
//
// This was 6912 (a continent, 47.8M tiles) and then 1728 while the shared world was still the plan.
// Neither number is lost: the generator is scale-invariant — the continental wavelengths are
// fractions of GRID_SIZE rather than absolute tiles, see worldgen.ts's CONTINENT — so growing back
// is this one constant, not a retuning pass. 512 is 32 × 16, an exact multiple of worldgen.ts's
// COARSE, so the coarse hydrology grid has no ragged final row to special-case.
//
// The derivation of the continent stands, and is what to return to if this ever becomes a world of
// many realms again:
//
// Measured against Lands of Lords' own reported numbers rather than guessed (its tile-detail pages
// prove one coordinate is one tile): continent Terra Borealis is 18,834 km² split across 113
// domains, and 113 domains at 14% of the land puts the whole world near 134,000 km². A tile is 20 m
// (400 m²), so a domain that size is ~59,620 tiles — a circle of radius 138 — and 113 of those over
// 14% of the world puts the world at ~48M tiles, which is 6912².
//
// Tile size stays 20 m deliberately. LoL's is 8.5 m and its cities look denser for it, but its cap
// is on *buildings*, not the tile — a finer tile here would spread the same buildings over more
// ground and read worse. Density comes from the reach shrinking and the population ceiling rising,
// which is what this pass does, not from a smaller tile.
export const GRID_SIZE = 512;

// START used to live here. It is derived from the terrain now — see `findStarts` in worldgen.ts —
// because a written-down coordinate cannot notice that the ground under it has become a lake.

// Zoom is continuous, but what the client draws is not — three named tiers, and these two numbers
// are the whole boundary between them. One pair of constants rather than a fact restated in both
// +page.svelte's tier derivation and MapCanvas's own "is this far enough out to skip the art" check,
// so the two can't quietly drift apart.
export const TIER_MIDDLE_MIN = 8; // below this: flat colour only, no art, no overlays
export const TIER_CLOSE_MIN = 24; // at or above this: full art, and buildings/pawns/roads draw

// Where ground cover stops drawing its art and becomes flat colour, while landmarks keep theirs.
// A third number rather than a third tier: the tier a player is in still comes from the pair above,
// and this only changes how one *kind* of terrain is painted inside the middle one.
//
// It exists because a 32px sprite does not survive being drawn at 12px — it loses its silhouette
// and becomes texture. Meadow and Forest cover about 70% of the map between them, so at middle
// distance their art stopped reading as grass and trees and started reading as speckle, busy enough
// to fight the river running through it. Water, mountain, hills and the deposits are sparse, and a
// sparse mark at 12px is exactly what "the range walls off the north, there is iron up there" wants.
//
// ponytail: tune by eye against the real map — it is a look, not a derivation, and this is the one
// number to move. Raise it and more of the zoom range is flat colour; lower it and detail survives
// further out. At or above TIER_CLOSE_MIN it stops meaning anything, because everything draws there.
export const TIER_DETAIL_MIN = 18;

// ---- The parchment wide zoom (#21, locked decision Q3) ----------------------------------------
// Pull back past the far tier and terrain fades toward parchment, so that what survives the fade is
// the political layer — realm pins now, borders and heraldry when they land. The colour is the same
// EDGE_OF_WORLD parchment MapCanvas already paints beyond the world's bounds, which is the point:
// zoomed all the way out, the map and the space around it become one sheet, and the marks on it are
// the content.
//
// Terrain never goes *fully* to parchment. At PARCHMENT_MAX the coast and the ranges are still
// legible as a wash under the pins — a country map you can find a place on, rather than a blank
// page. Tune this by eye against the real map; it is a look, not a derivation.
export const PARCHMENT_MAX = 0.78;

// The cell size at which the fade reaches PARCHMENT_MAX. Below one pixel per tile there is no
// terrain detail left to protect — a tile isn't even a pixel — so this is where "country zoom"
// begins regardless of how big the world is.
const PARCHMENT_FULL_CELL = 1;

/**
 * How much parchment washes over the terrain at this zoom: 0 at and above `TIER_MIDDLE_MIN` (the
 * middle tier paints terrain plainly, so the fade must be gone by the time the tiers swap or the
 * boundary would show as a step), rising to `PARCHMENT_MAX` at and below one pixel per tile.
 *
 * Ramped in log space, not linearly in `cell`, because zoom itself is multiplicative — every wheel
 * notch multiplies the cell size by a constant. Log spacing makes one notch one equal step of fade
 * the whole way out; a linear ramp would dump most of the change into the first few notches and
 * then creep.
 */
export function parchmentAlpha(cell: number): number {
	if (cell >= TIER_MIDDLE_MIN) return 0;
	if (cell <= PARCHMENT_FULL_CELL) return PARCHMENT_MAX;
	return (
		PARCHMENT_MAX *
		(Math.log(TIER_MIDDLE_MIN / cell) / Math.log(TIER_MIDDLE_MIN / PARCHMENT_FULL_CELL))
	);
}

// The opening reach radius — one number, two jobs. It is the first rung of the seeded
// reach_milestone table, and it is the circle `findStarts` (worldgen.ts) must guarantee holds a
// Forest and a Stone outcrop before it will settle on a hamlet: the sphere of influence gates
// gathering as well as building, so "reachable" now means "in reach" from the very first tile.
// Authored once here, in the `eligibleTypeIds` shape this codebase already prefers, so the search
// and the seeded table it is searching for can never quietly disagree about where the ladder starts.
export const START_REACH_RADIUS = 6;

// The top rung of the seeded reach_milestone table — the largest a settlement's sphere of
// influence ever grows (seed.ts's own MILESTONES asserts its last radius matches this, the same
// way it asserts the first matches START_REACH_RADIUS).
//
// **64, down from a measured Lands of Lords domain's 138, and that is the point.** The old number
// was derived from LoL's own land area per domain, and it is the right answer for a world of many
// neighbouring realms. For one player it produced a city that was not a city: the population caps
// at what your housing holds, so a grown settlement is on the order of a hundred buildings, and a
// hundred buildings scattered over the ~59,820 tiles inside radius 138 covers 0.2% of the ground.
// The map read as a hamlet with an enormous exclusion zone around it.
//
// Radius 64 is ~12,868 tiles, ~2.6 km across, and the same settlement grown to the new ladder's
// 5,000 people fills a few percent of it — roughly twenty-five times the density, and the first
// version of this game where a town looks built rather than sprinkled.
//
// **A game-feel number, not a derived one.** It trades reachable land for density: resources inside
// the reach shrink with the circle, so this is exactly the knob to move if the settlement starves or
// if the city later reads as cramped. Moves with seed.ts's MILESTONES; see the ladder there.
export const MATURE_REACH_RADIUS = 64;

/**
 * The world coordinate (in cell units, fractional) under a pane-relative pixel — read the pane's
 * own scrollLeft/scrollTop as `scroll` and a pixel offset from the pane's edge as `px`, on the same
 * axis. The one piece of arithmetic MapCanvas's hit testing and the zoom-about-cursor maths below
 * both need, so it exists once rather than as two copies that could disagree about a half-pixel.
 */
export function tileAt(scroll: number, px: number, cell: number): number {
	return (scroll + px) / cell;
}

/**
 * The scroll offset that keeps the same world point under the same pixel after `cell` becomes
 * `nextCell` — "zoom about the cursor" is just `tileAt` read backwards at the new scale. Wheel,
 * pinch and the +/- buttons all call this once per step; the invariant it guarantees — the point
 * under the pointer never drifts — is what world.test.ts pins.
 */
export function zoomAbout(scroll: number, px: number, cell: number, nextCell: number): number {
	return tileAt(scroll, px, cell) * nextCell - px;
}

/**
 * The screen-pixel edge of tile coordinate `t` — round `t * cell - scroll` once, rather than
 * rounding a cell's left and right edges as two independent computations. That one rounding is
 * what MapCanvas's `draw()` calls for a tile's right edge (`t = x + 1`) and its right neighbour's
 * left edge (the same `t = x + 1`) — same inputs, same function, so the two can never land on
 * different sides of a half-pixel. Two edges rounded separately (`Math.round(x * cell)` and
 * `Math.round((x + 1) * cell)` computed from a running offset, say) can drift apart at a
 * fractional `cell`, which is exactly the seam Fault 2 was: antialiasing painted the gap as a
 * lighter gridline nobody drew. world.test.ts pins the no-gap, no-overlap property this buys.
 */
export function snappedEdge(t: number, cell: number, scroll: number): number {
	return Math.round(t * cell - scroll);
}

/**
 * Where a world tile coordinate lands on the minimap, in minimap pixels — `size` is the minimap's
 * own square side (it is a fixed-size square regardless of the main view's zoom), and the whole
 * world (0..GRID_SIZE) maps onto it linearly. One line, but exactly the arithmetic that goes wrong
 * by a factor or an offset if it were reimplemented separately for the viewport rectangle and the
 * settlement pins — see `minimapToWorld` for its inverse, which click-to-travel uses.
 */
export function worldToMinimap(t: number, size: number): number {
	return (t / GRID_SIZE) * size;
}

/**
 * The inverse of `worldToMinimap` — the world coordinate under a minimap-relative pixel. Clicking or
 * dragging the minimap goes through this rather than a second copy of `GRID_SIZE / size`, so a click
 * can never land on a tile the drawn viewport rectangle disagrees with.
 */
export function minimapToWorld(px: number, size: number): number {
	return (px / size) * GRID_SIZE;
}

export type OrderReason =
	| 'OUT_OF_BOUNDS'
	| 'UNKNOWN_BUILDING_TYPE'
	| 'TILE_NOT_BUILDABLE'
	// Outside the realm's reach — the sphere of influence a Marketplace projects. Gates both a
	// build order and a gather assignment (it's a sphere of influence, not a building permit); it
	// does *not* gate crafting or training, because both happen at a building and a building is
	// necessarily inside the reach that let it be built — a second check there would guard a case
	// that cannot arise.
	| 'OUTSIDE_REACH'
	| 'TILE_OCCUPIED'
	| 'NO_IDLE_CHARACTER'
	| 'INSUFFICIENT_RESOURCES'
	| 'TILE_YIELDS_NOTHING'
	| 'MISSING_REQUIRED_BUILDING'
	// A realm-wide build prerequisite isn't met — you don't yet own the building this type needs
	// (a Stone wall before any Quarry). Distinct from MISSING_REQUIRED_BUILDING, which is
	// tile-local ("a Quarry on *this* tile"); this one is "a Quarry *anywhere*".
	| 'MISSING_PREREQUISITE'
	| 'UNKNOWN_OPERATION'
	// Training-specific: a settler is needed (not just any idle body), a School must stand on the
	// tile, and the chosen profession must exist.
	| 'NO_IDLE_SETTLER'
	| 'MISSING_SCHOOL'
	| 'UNKNOWN_PROFESSION'
	// Restyling something that is not a road you own. Deliberately one reason for both halves —
	// "no such building" and "not a road" — because a building belonging to somebody else must not
	// be distinguishable from one that does not exist.
	| 'NOT_A_ROAD'
	// Crafting: the tile holds no workshop of yours (no building, someone else's, or one whose type
	// carries no recipe — one reason for all three, same argument as NOT_A_ROAD), and a workshop
	// already working a batch takes no second one.
	| 'NOT_A_WORKSHOP'
	| 'WORKSHOP_BUSY';

// crewSize is how many bodies to send — a *maximum*, not a requirement: the order takes up to that
// many of the qualifying idle workers and is happy with fewer. Optional on the wire so an older
// client, and every existing caller, still means "one".
//
// allowedProfessionIds narrows who may work it. Absent, null or empty all mean anyone — an empty
// list is a player who unchecked everything, and reading that as "nobody may build this" would be
// a rule they didn't ask for.
export type OrderRequest = {
	x: number;
	y: number;
	buildingTypeId: number;
	crewSize?: number;
	allowedProfessionIds?: number[] | null;
};
export type TrainRequest = { x: number; y: number; professionId: number };
// Ordering a batch at a workshop. No buildingTypeId: the tile already holds the building, and that
// building's type *is* the recipe — asking the client to name it would be asking it to agree with
// what is standing there.
export type CraftRequest = {
	x: number;
	y: number;
	crewSize?: number;
	allowedProfessionIds?: number[] | null;
};

// The same shape as an order, because it asks the same question — it just doesn't spend.
export type EstimateRequest = OrderRequest;
export type EstimateResponse = {
	/**
	 * Whole seconds from placing the order to the finished building, travel included — and null
	 * with an empty crew, which is the honest answer to "when?" for a build that has nobody to do
	 * it yet. It will queue, and the panel says so instead of quoting a time it cannot know.
	 */
	seconds: number | null;
	quality: number | null;
	/** The bodies that would go, best first. `name`/`professionId` null for a settler. */
	crew: { characterId: number; name: string | null; professionId: number | null }[];
};

// Where the five bands fall. Tuning, not structure — retune the numbers, not the code.
//
// Five even cuts of [0.15, 0.80]: the settler baseline at the bottom, and at the top the observed
// ceiling of a well-rolled specialist working their own trade (a Carpenter measured at 0.80 —
// bundle 0.7 swung up by good stats). Anchored on what the game actually produces rather than on
// the round numbers in the design, because a band that never changes as you rebuild the crew tells
// the player nothing, which is the exact failure showing a raw 0.44 would have been.
const BANDS: [number, string][] = [
	[0.28, 'Rough'],
	[0.41, 'Fair'],
	[0.54, 'Good'],
	[0.67, 'Fine']
];

/**
 * Quality as a word. `0.44` on screen is not information — nobody knows whether that is good, and
 * the raw number belongs in a tooltip rather than the sentence.
 *
 * One function, used by both the preview and the finished building, so the two can never disagree
 * about what a number means. That is the whole reason it is here rather than inline in the panel.
 */
export function qualityBand(quality: number): string {
	return BANDS.find(([ceiling]) => quality < ceiling)?.[1] ?? 'Masterwork';
}

// ponytail: still the whole world's worth of terrain and catalog on the wire — 16,384 small ints
// row-major, plus one dense same-length array for the live deposit levels (`tileQuantity`), most of
// whose entries are `null`. `tileCapacity` used to be a second dense array here; it shipped the
// same fact 16,384 times (capacity is a pure function of terrain type, per terrainType.capacity
// below), so it moved into the catalog instead. `tileQuantity` stays dense — going sparse trades
// bytes for client code, and that trade wants a measurement before it's made, not a guess. Viewport
// culling still belongs to the map-client epic; this does not wait for it.
//
// **FIXED — see world.server.ts's `readWorldStatic`/`readWorldLive` and the history in CLAUDE.md.**
// The measured problem was never this type's size on the wire (~6 KB gzipped, and fine): it was
// that every `/api/world` read ran the two full-grid queries behind `terrain`/`terrainTypes` again
// — 28,583 rows, ~1.3 MB of Neon egress — on a 30-second heartbeat, static content that only moves
// when `npm run seed` runs. The fix is this split: `WorldStatic` is everything that answer never
// changes for, served once per content version and cached at the CDN edge
// (`GET /api/world/static/[version]`, `max-age=31536000, immutable`); `WorldLive` is everything that
// moves with a write or the clock, and is all `GET /api/world`'s heartbeat fetches now. `WorldPayload`
// stays the shape the rest of the client already consumes — the mutation endpoints
// (`/api/orders` and friends) still return one composed payload, and the boot/heartbeat path merges
// the two halves back into it (see the client's `applyLive`) — so nothing downstream of `world` in
// +page.svelte had to change.
export type WorldStatic = {
	gridSize: number;
	terrainTypes: {
		id: number;
		/**
		 * The single character worldgen.ts emits for this terrain. The join between the generated
		 * world and the catalog: the client generates a tile's char locally and looks the row up by it,
		 * which is what replaced shipping one terrain id per tile.
		 */
		char: string;
		displayName: string;
		color: string;
		/** Symbol id in Sprites.svelte, minus the `i-` prefix. Unknown key ⇒ colour only. */
		icon: string;
		buildable: boolean;
		yieldsResourceId: number | null;
		// The building types legal on this terrain, computed server-side by `eligibleTypeIds` — the
		// same rule the server gate enforces, so the menu can only ever offer what the writer allows.
		// Empty on unbuildable ground and on a deposit whose extractor doesn't exist yet.
		buildableTypeIds: number[];
		// How much a tile of this terrain holds when full; null where the deposit is infinite (never
		// runs out) or the ground yields nothing. One value per *type*, not per tile — the seed writes
		// the same capacity to every tile of a given terrain, so a per-tile array on the wire would be
		// the identical fact repeated once per tile. `tileQuantity` on `WorldLive` is still per-tile:
		// the live level genuinely differs tile to tile as players draw it down.
		capacity: number | null;
	}[];
	// icon names a symbol in Sprites.svelte, minus the `i-` prefix — what the resource bar draws
	// in place of the word. Unknown or empty ⇒ nothing drawn.
	resources: { id: number; displayName: string; icon: string }[];
	// The professions a settler can be trained into, for the School's Train picker. Global
	// catalog, unfiltered by player — the callings the world offers, like building types.
	professions: { id: number; displayName: string }[];
	// What each building type costs. A type with no entries is free.
	buildingCosts: { buildingTypeId: number; resourceId: number; quantity: number }[];
	// What one batch consumes at each workshop — the same shape as buildingCosts, because it is the
	// same question asked of the other table. Only workshop types appear.
	recipeInputs: { buildingTypeId: number; resourceId: number; quantity: number }[];
	buildingTypes: {
		id: number;
		displayName: string;
		icon: string;
		buildSeconds: number;
		// How many settlers this type houses — the population cap is the SUM over what you have
		// built. On the wire so the build menu can say "houses 10" beside the price, which is the
		// only way a Longhouse's whole point is legible *before* you pay for it.
		housingCapacity: number;
		// What this type does to the ground's movement cost; null means nothing. Non-null is what
		// makes a type *linear infrastructure* — the client draws it as arms joining its own kind
		// rather than as a single building sprite, and routing walks bodies onto it.
		movementCost: number | null;
		// The type that must stand somewhere in your realm before this one can be placed; null if
		// none. The client greys a type whose prerequisite isn't owned, labelled with its name.
		requiresBuildingTypeId: number | null;
		// The recipe, all three or none of them. Non-null is what makes a type a **workshop**: the
		// client offers "Make 10 Planks" on one you own, and nothing else in the payload says so.
		producesResourceId: number | null;
		outputQuantity: number | null;
		craftSeconds: number | null;
	}[];
};

export type WorldLive = {
	now: string;
	// The content version `readWorldStatic` was built against — the seed's `contentVersion`,
	// unpacked here. The client compares this against whatever `WorldStatic` it has cached and
	// refetches statics on a mismatch *before* merging — the consistency contract that keeps a live
	// response from ever being read against a stale terrain array.
	worldVersion: string;
	// Set by the /api/world route, not by readWorldLive — it is a fact about *this request*
	// (the realm you asked for was gone), not about the world. True on exactly one response,
	// so the client makes it sticky rather than re-reading it.
	worldReset?: boolean;
	// This reader's own player id — the "is this mine" key for `buildings`/`settlements` below,
	// now that both carry every realm's, not just yours (VISION #4's reversal: a tile is a
	// physical place again, so what's built on it is public). Nothing else on the wire needs it:
	// `characters`, `stock`, `operations` and `reach` stay filtered to you alone.
	playerId: number;
	// The realm's sphere of influence — a circle of `radius` tiles around its Marketplace, in the
	// same (x, y) the rest of the wire uses. Drawn by the client (MapCanvas's `arc()`) and enforced
	// by the server (world.server.ts's `withinReach` gate) from these same three numbers, so the
	// line drawn and the line enforced can never disagree. Null only in principle — resolveWorld
	// throws rather than ever shipping a realm with no Marketplace, so a live payload always
	// carries a real circle; the type stays nullable for the moment before a world has loaded.
	reach: { x: number; y: number; radius: number } | null;
	// What you hold, one entry per resource — fractional, because accrual is continuous. The
	// client floors it; the server never does.
	//
	// ratePerHour is where it is heading: everything being earned right now minus everything being
	// eaten, signed, for the +/- beside the number. Computed by the server (see `netRates`) rather
	// than by the client, because it is economy arithmetic — a second implementation in the panel
	// would be free to disagree with the one that actually moves the stock.
	stock: { resourceId: number; quantity: number; ratePerHour: number }[];
	// Row-major like `terrain`, on `WorldStatic`. How much this tile still holds right now; null
	// The tiles this player has drawn down, and how much is left on each right now — `i` is the same
	// row-major index `terrain` uses. **Only the drawn ones.** Any tile absent from this list is
	// still at its terrain type's `capacity` (on the static payload), and a terrain type with a null
	// capacity never runs down at all, so it never appears here.
	//
	// It was a dense grid-length array until the world reached 1024×1024, and the reasoning for that
	// is worth keeping rather than deleting: dense meant the client never had to reconstruct
	// anything, and reconstruction is the arrangement that can be got wrong. At 128×128 that cost
	// 16 KB and the trade was correct. At 1024×1024 the same array measured **4.599 MB of a 4.60 MB
	// response** — 99.98% of the payload, 321,937 of a million entries saying only "this forest is
	// untouched" — shipped on every thirty-second heartbeat, while `tile_stock` held dozens of rows.
	// The old note said the sparse form was a real trade waiting on a measurement; this is the
	// measurement, and it is not close.
	//
	// Draw-down is still per player against shared terrain (see the schema's note on `tile_stock`);
	// who may *build* where went world-global with VISION #4's reversal, but who has cut which
	// forest did not, and those are separate questions.
	drawnTiles: { i: number; quantity: number }[];
	// PUBLIC — every realm's, not just yours. "What is physically on the map is public; what is in
	// your ledger is private" (VISION #4's reversal): position, building type and playerId (the
	// owner) are things standing on the ground, so anyone can see them. quality is workmanship —
	// part of your ledger, not the ground — so the server nulls it out on a building you don't own;
	// roadMask stays public on every owner's roads, because a shared network has to draw as one
	// continuous road regardless of who paved which tile of it.
	buildings: {
		id: number;
		x: number;
		y: number;
		buildingTypeId: number;
		playerId: number;
		/** Null if this isn't yours — see the type's own comment. */
		quality: number | null;
		roadMask: number | null;
	}[];
	// PUBLIC, same reasoning as `buildings`: every realm's anchor and whose it is, so a pulled-back
	// view can mark more than just your own hamlet. Cheap — one row per realm, not per building.
	// `name` is resolved server-side from the start position this realm claimed, not stored — see
	// `settlementName`. It rides the wire rather than being recomputed on the client because the
	// client has no way to know which start position a settlement sits on; the string is a dozen
	// bytes against a payload already carrying the realm's coordinates.
	settlements: { x: number; y: number; playerId: number; name: string }[];
	// PRIVATE — yours only. Unlike buildings, a body is not a fact standing on the ground; it is
	// what you are doing with your own people, which stays in your ledger.
	//
	// professionId null ⇒ settler (a dot); set ⇒ a named specialist (drawn distinct). name is
	// the specialist's, null for a settler.
	//
	// The four stats ride along for the citizens roster — which of your two Masons is the better
	// one is the whole reason to open it, and they are all-or-nothing with the profession (the
	// character_tier CHECK holds that), so a settler simply has none.
	characters: {
		id: number;
		x: number;
		y: number;
		speed: number;
		professionId: number | null;
		name: string | null;
		strength: number | null;
		dexterity: number | null;
		constitution: number | null;
		intelligence: number | null;
	}[];
	// PRIVATE — yours only, same reasoning as `characters`: what you are doing, not what is
	// standing there. A build genuinely in progress on someone else's tile is real, but it doesn't
	// appear here for you — the tile simply refuses TILE_OCCUPIED until it resolves into a public
	// `building` row, the same way a queued order of your own does before it starts.
	operations: {
		id: number;
		type: OperationType;
		// Both null on a gather: it builds nothing, and it never finishes on its own. On a **craft**
		// this names the workshop the batch is being made at, not something being raised — which is
		// why every site-ghost and build-list filter here keys on `type === 'build'` rather than on
		// this being set.
		buildingTypeId: number | null;
		// The profession a train operation will grant; null on build/gather.
		professionId: number | null;
		destX: number;
		destY: number;
		// Both null on a queued build: it is holding its tile and its paid-for cost, waiting for a
		// worker to free. It has no crew, so it has no travel legs to draw either.
		startedAt: string | null;
		completeAt: string | null;
		// The crew. One entry for a gather or a training; a build may have several. The route and the
		// arrival are per-body because members leave from their own tiles and walk their own way —
		// the client composes one TravelLeg per worker from `{path, op.startedAt, travelDoneAt:
		// arrivesAt}`.
		//
		// `path` is the route as walked (row-major tile indices, origin first), stored rather than
		// recomputed: the body must be drawn on the route the server *timed it on*, and a road built
		// while it is walking must not reroute it retroactively.
		workers: { characterId: number; path: number[]; arrivesAt: string }[];
	}[];
};

// The shape every part of the client downstream of `world` still consumes — composed rather than
// declared field-by-field, so svelte-check is what enforces the static/live split staying complete
// and non-overlapping, not a comment promising it is.
export type WorldPayload = WorldStatic & WorldLive;

// 'craft' is a batch at a workshop: a build in all but its ending — cost taken up front, crew solved
// by the same arithmetic, one completion time — that adds to stock instead of raising a building.
export type OperationType = 'build' | 'gather' | 'train' | 'craft';

export type AssignRequest = { x: number; y: number };

/**
 * How much a worker has taken since they were last paid out. Pure and database-free, which
 * is the point: continuous accrual is the one thing in this game that cannot be checked by
 * watching it — a thirty-day regrowth is not a test you run — so the arithmetic lives
 * somewhere `npm test` can reach it.
 *
 * Integrating elapsed time on read, rather than ticking, is what makes a week away come out
 * the same as a hundred small visits. Nothing here depends on how often it is called.
 *
 * A negative interval is not an error to shout about: `accrued_at` starts at the moment the
 * worker *arrives*, so every read while they are still walking asks about time that has not
 * happened yet. The honest answer to that is zero.
 *
 * Two clocks, because there genuinely are two. `workedSeconds` is how long *this worker* has
 * gone unpaid; `agedSeconds` is how long the *tile* has gone unmeasured. They are equal while
 * one person works one tile without pause, and they come apart the moment a tile is abandoned
 * and later returned to — a forest keeps growing whether or not anybody is standing in it.
 */
export function accrue(
	ratePerHour: number,
	workedSeconds: number,
	// null is an infinite deposit — stone, clay, iron, forage. No capacity, no clamp, no floor
	// to run into: the worker simply takes their rate.
	deposit: {
		quantity: number;
		capacity: number;
		regrowSeconds: number;
		agedSeconds: number;
	} | null
): { harvested: number; quantity: number | null } {
	const wanted = workedSeconds > 0 ? (ratePerHour * workedSeconds) / 3600 : 0;
	if (!deposit) return { harvested: wanted, quantity: null };

	const grown =
		deposit.agedSeconds > 0 ? (deposit.capacity / deposit.regrowSeconds) * deposit.agedSeconds : 0;
	// You cannot take more than is there, and what regrew during the interval is there to be
	// taken. At an emptied tile this is what the worker is left with — the regrowth itself,
	// which at ~1 tree per 29 hours against 1 per 20 minutes reads as "this forest is
	// finished" without needing a special case that says so.
	const harvested = Math.min(wanted, deposit.quantity + grown);
	// Clamped at both ends: a tile cannot go below empty, and cannot regrow past full.
	const quantity = Math.min(Math.max(deposit.quantity + grown - harvested, 0), deposit.capacity);
	return { harvested, quantity };
}

/**
 * Which way each resource is moving, per real hour, right now — the signed number the resource bar
 * paints green or red.
 *
 * Pure and database-free like `accrue` and `population`, and for the same reason: it is the only
 * thing on screen that claims to predict the future, so the two ways it can lie are worth pinning
 * in `npm test` rather than squinting at.
 *
 * **A worker still walking earns nothing.** `accrue` bills from the moment a body *arrives*, so a
 * gather ordered across the map contributes zero until then, and the bar has to say the same or it
 * is quoting income nobody is producing yet. Arrivals are per-body (a crew leaves from its own
 * tiles), so the rate steps up as they land.
 *
 * **Food drains by head count**, at the settlement's own per-capita rate — the same product
 * `population` charges. This is the one entry that is normally negative, and a hamlet whose forager
 * cannot cover its own mouths reads as red before anybody starves, which is the point.
 *
 * Not modelled, deliberately: a finite deposit running dry mid-hour (the rate is instantaneous, not
 * a forecast), and a build that will spend from stock on completion (already spent — cost is taken
 * at order time).
 */
export function netRates(
	gathers: {
		resourceId: number;
		unitsPerHour: number;
		qualityMultiplier: number;
		/** Epoch ms each body on this job reaches the tile. */
		arrivals: number[];
	}[],
	nowMs: number,
	food: { resourceId: number; perCapitaHour: number; population: number } | null
): Map<number, number> {
	const rates = new Map<number, number>();
	const add = (resourceId: number, delta: number) =>
		rates.set(resourceId, (rates.get(resourceId) ?? 0) + delta);
	for (const g of gathers) {
		const working = g.arrivals.filter((a) => a <= nowMs).length;
		if (working > 0) add(g.resourceId, g.unitsPerHour * g.qualityMultiplier * working);
	}
	if (food) add(food.resourceId, -food.population * food.perCapitaHour);
	return rates;
}

export type PopulationConfig = {
	growthPerHour: number;
	foodPerCapitaHour: number;
	starvePerHour: number;
};

/**
 * How a settlement's population and its food move over an interval. Pure and database-free for
 * the same reason as `accrue`: this runs in real time whether or not anyone is watching, so the
 * arithmetic has to live where `npm test` can reach it.
 *
 * One interval, three coupled things:
 *  - **Food** drains at `pop × foodPerCapitaHour`. It is stored fractional and drained smoothly
 *    over the whole elapsed interval, so the number on screen always agrees with the clock.
 *  - **Growth**: while there is spare housing *and* food, settlers accrue at `growthPerHour`.
 *  - **Starvation**: once food runs out, people leave at `starvePerHour` — gently, which lessens
 *    the drain and lets the settlement self-correct. No hard cliff.
 *
 * Piecewise, not a loop: food covers the first `fedSeconds` of the interval (the whole of it, or
 * up to the single crossover instant `food / drainRate`), and the settlement starves for the
 * rest. Growth pressure accrues over the fed part, starvation pressure over the hungry part.
 *
 * People are whole but the pressures are fractional, so the sub-person remainder is carried in
 * `accrued` — a *signed* accumulator (positive = a birth pending, negative = a departure pending)
 * threaded back in by the caller. That carry, not the interval length, is what makes the result
 * independent of how often it is called. Two backlog clamps mirror `grow`'s old ones: at the cap
 * positive pressure is discarded (a House built after a week full fills gradually, not instantly),
 * and at zero population negative pressure is discarded (an emptied realm doesn't owe deaths).
 *
 * ponytail: within one interval `pop` is treated as constant for the food crossover — births and
 * deaths that land mid-interval don't retroactively re-rate the drain. Exact only when pop holds
 * (at the cap, or with no food crossover); elsewhere it is close at read cadence, and seeding
 * `foodPerCapitaHour` below one forager's yield keeps the common "a forager feeds the hamlet"
 * case correct. Split the interval at each birth/death if starvation ever feels wrong.
 */
export function population(
	pop: number,
	capacity: number,
	food: number,
	accrued: number,
	config: PopulationConfig,
	elapsedSeconds: number
): { born: number; died: number; foodDrained: number; accrued: number } {
	if (elapsedSeconds <= 0) return { born: 0, died: 0, foodDrained: 0, accrued };

	// How long food lasts within this interval. pop constant across the interval (see ponytail).
	const drainPerSecond = (pop * config.foodPerCapitaHour) / 3600;
	const fedSeconds =
		drainPerSecond > 0 ? Math.min(elapsedSeconds, food / drainPerSecond) : elapsedSeconds;
	const foodDrained = drainPerSecond * fedSeconds; // = food when it runs out, else the full draw
	const starveSeconds = elapsedSeconds - fedSeconds;

	let acc = accrued;
	// Growth only where there is room *and* food. The `food > 0` gate is what stops an empty,
	// unprovisioned settlement from conjuring settlers from nothing — with no mouths the drain is
	// zero and `fedSeconds` spans the whole interval, so without it a realm at zero pop and zero
	// food would still "grow". A stocked empty settlement does repopulate, which is the recovery
	// path out of a starvation wipe. The fraction over the cap is not banked.
	if (capacity - pop > 0 && food > 0) acc += (config.growthPerHour * fedSeconds) / 3600;
	// Departures accrue over the hungry tail. Gentle by design — a low rate reads as "people
	// drift away" rather than "the town dies at once".
	acc -= (config.starvePerHour * starveSeconds) / 3600;

	let born = 0;
	let died = 0;
	while (acc >= 1 && pop + born < capacity) {
		born++;
		acc -= 1;
	}
	while (acc <= -1 && pop - died > 0) {
		died++;
		acc += 1;
	}
	// No banking a backlog at either wall: full house discards surplus growth pressure, empty
	// realm discards surplus starvation pressure. Between the walls the fraction is kept.
	if (pop + born >= capacity && acc > 0) acc = 0;
	if (pop - died <= 0 && acc < 0) acc = 0;

	return { born, died, foodDrained, accrued: acc };
}

// A specialist's stat sheet, rolled once at training. Kept in [STAT_MIN, STAT_MAX] so every
// specialist is competent but no two are identical — the spread is what makes one genuinely
// better than another (Slice 6 turns it into output). Range is a seed constant, not live-tunable
// balance data: it shapes character generation, not the economy a running world is balanced on.
export const STAT_MIN = 3;
export const STAT_MAX = 8;
export type Stats = {
	strength: number;
	dexterity: number;
	constitution: number;
	intelligence: number;
};

/**
 * A tiny seeded generator, for the two callers that want `rollStats`/`pickName` to be repeatable:
 * `npm test`, which pins the roll, and `scripts/village.ts`, which wants the same `--pop` to name
 * the same people twice. Production passes `Math.random` instead and wants no seed at all.
 *
 * A plain LCG. It is not good randomness and does not need to be — the only property asked of it
 * is that the same seed gives the same sequence in Node and in the browser, which integer
 * arithmetic in [0, 2^31) gives for free.
 */
export function seeded(seed: number): () => number {
	return () => {
		seed = (seed * 1103515245 + 12345) & 0x7fffffff;
		return seed / 0x7fffffff;
	};
}

/**
 * Rolls a specialist's four base stats. Takes its randomness as an argument — pure given the
 * `rng`, so a seeded generator makes the roll a repeatable unit test rather than a coin flip
 * `npm test` can't pin. Each stat is a uniform integer in [STAT_MIN, STAT_MAX].
 */
export function rollStats(rng: () => number): Stats {
	const span = STAT_MAX - STAT_MIN + 1;
	const roll = () => STAT_MIN + Math.floor(rng() * span);
	return { strength: roll(), dexterity: roll(), constitution: roll(), intelligence: roll() };
}

// The pool trained specialists are named from. Flavor, not balance — a seed constant, and
// deliberately neutral-European placeholder names (the feudal-Japan reskin swaps this list, per
// VISION). Public-repo-safe: no real people.
export const NAME_POOL = [
	'Aldric',
	'Rowena',
	'Bertram',
	'Maud',
	'Cedric',
	'Edith',
	'Godwin',
	'Hilda',
	'Oswin',
	'Mabel',
	'Reyner',
	'Sib',
	'Wat',
	'Alditha',
	'Emory',
	'Joan',
	'Leofric',
	'Cwen',
	'Osric',
	'Milburga'
];

/**
 * Picks a specialist name, preferring one not already in `taken`. Pure given `rng`. When every
 * name is taken it reuses one rather than failing — duplicate names are a cosmetic shrug, not a
 * bug, and a realm with twenty specialists is far past this epic's concern.
 */
export function pickName(rng: () => number, taken: Set<string> = new Set()): string {
	const free = NAME_POOL.filter((n) => !taken.has(n));
	const pool = free.length ? free : NAME_POOL;
	return pool[Math.floor(rng() * pool.length)];
}

// ---- Place names (#26) -------------------------------------------------------------------------
// A settlement's name belongs to the *ground*, not to whoever currently holds it: it is derived from
// the start position, so a realm that is abandoned and reclaimed comes back as the same place under a
// new lord. Nothing is stored — there is no name column, no migration and no backfill, because a
// deterministic function of a stable id is cheaper than a string nobody edits.
//
// Person names (NAME_POOL above) are a fixed list with a `taken` set. That cannot work here: a
// continent has thousands of settlements and a list would run out and start repeating. Place names
// compound instead — a modifier, a stem and an ending — which is also how the real ones were built.
const PLACE_STEMS = [
	'Ash',
	'Bram',
	'Brack',
	'Cald',
	'Corn',
	'Crow',
	'Dun',
	'Elm',
	'Fal',
	'Fen',
	'Gars',
	'Glen',
	'Hal',
	'Har',
	'Haw',
	'Hay',
	'Hazel',
	'Holm',
	'Ing',
	'Kest',
	'Kirk',
	'Lang',
	'Lark',
	'Ley',
	'Lin',
	'Marl',
	'Mel',
	'Mor',
	'Oak',
	'Ot',
	'Pen',
	'Quar',
	'Rav',
	'Red',
	'Ridge',
	'Row',
	'Rush',
	'Sal',
	'Sedge',
	'Shel',
	'Skel',
	'Stan',
	'Stock',
	'Stone',
	'Thorn',
	'Thrush',
	'Til',
	'Wal',
	'Wan',
	'Weald',
	'Wen',
	'Wend',
	'Whit',
	'Wil',
	'Win',
	'Wroth',
	'Wray',
	'Wyn',
	'Yar',
	'Bark',
	'Cress',
	'Dern',
	'Frith',
	'Nor'
];
const PLACE_ENDINGS = [
	'ton',
	'ford',
	'bury',
	'wick',
	'ham',
	'field',
	'combe',
	'dale',
	'mere',
	'stead',
	'worth',
	'thorpe',
	'by',
	'leigh',
	'shaw',
	'moor',
	'brook',
	'cote',
	'den',
	'gate',
	'hurst',
	'well',
	'wold',
	'church'
];
// Empty first, and that position is load-bearing: modifiers are how the *second* place with a name
// gets distinguished from the first, which is why real maps have one Missenden and then Great and
// Little Missenden. Drawing one uniformly per settlement instead would leave nine names in ten
// carrying a "Great" or a "North" and the whole map reading as machine output.
const PLACE_MODIFIERS = [
	'',
	'Upper ',
	'Lower ',
	'Great ',
	'Little ',
	'North ',
	'South ',
	'East ',
	'West ',
	'Old ',
	'New '
];

// 64 × 24 = 1,536 plain names, exhausted before any modifier is spent — so every settlement on a map
// with fewer than 1,536 realms is called something plain. 79 openings exist today.
const PLAIN_SPACE = PLACE_STEMS.length * PLACE_ENDINGS.length;

// Coprime with PLAIN_SPACE (= 2^9 · 3), which is the whole reason this is collision-free rather than
// merely unlikely to collide: multiplying by a unit modulo the space is a *bijection*, so two
// different start positions cannot land on the same name. A plain hash would have been a coin flip —
// 79 starts drawn from 1,536 names collide essentially always by the birthday bound. Scattering
// matters too: start ids are seeded outward from the map centre, and without the multiply the middle
// of the world would be one alphabetical run.
const PLACE_STRIDE = 7919;

/**
 * The name of the settlement standing on start position `startId` — stable for that ground forever,
 * whoever holds it. Unique across 16,896 openings; past that it repeats, which is 200× more ground
 * than the world currently offers.
 */
export function settlementName(startId: number): string {
	// Which pass through the plain names this id falls in. Pass 0 spends no modifier at all.
	const pass = Math.floor(startId / PLAIN_SPACE) % PLACE_MODIFIERS.length;
	const n = ((startId % PLAIN_SPACE) * PLACE_STRIDE) % PLAIN_SPACE;
	const stem = PLACE_STEMS[Math.floor(n / PLACE_ENDINGS.length)];
	return PLACE_MODIFIERS[pass] + stem + PLACE_ENDINGS[n % PLACE_ENDINGS.length];
}

export type SkillConfig = {
	// What an untrained settler works at — a flat multiplier on the reference rate.
	settlerBaseline: number;
	// How much a specialist's two governing stats swing their output around the trained value.
	skillCurve: number;
};

/**
 * The multiplier a worker applies to a job's flat rate — the whole "who does it changes the
 * result" mechanic in one pure function, so it can be pinned in `npm test` rather than felt for.
 *
 * A settler (no skill bundle for this work, or no rolled stats) works at `settlerBaseline` — slow
 * and poor, the same for every anonymous body. A specialist trained for this skill works at their
 * `bundleValue`, swung by how their two governing stats compare to the middle of the roll range:
 * a strong-for-the-job specialist beats a weak one, and both beat a settler by roughly the 4–5×
 * the design asks for (baseline ~0.15 against a bundle ~0.7).
 *
 * A specialist doing work *outside* their profession — a Mason sent to forage — has no bundle
 * for it and falls to the settler baseline, so profession is a real choice, not a free upgrade.
 * The floor keeps even a poorly-rolled specialist from dropping below a settler at their own craft.
 *
 * Derived, never stored: the caller recomputes this from the live bundle at each assignment and
 * snapshots only the result onto the operation, so retuning a profession reaches the next job a
 * specialist takes (the design's "a balance edit still moves them") without rewriting history.
 */
export function skillValue(
	bundleValue: number | null,
	statA: number | null,
	statB: number | null,
	config: SkillConfig
): number {
	if (bundleValue === null || statA === null || statB === null) return config.settlerBaseline;
	const mid = (STAT_MIN + STAT_MAX) / 2;
	const statAvg = (statA + statB) / 2;
	const mult = bundleValue * (1 + (config.skillCurve * (statAvg - mid)) / mid);
	// Never worse at your own trade than an untrained settler, whatever the roll.
	return Math.max(config.settlerBaseline, mult);
}

/**
 * Each member's effort per second, in the order given. The whole crew rule lives here: sort by
 * competence, and the *k*-th best works at `1/√k` of their own pace.
 *
 * Two things fall out of that one weighting, and they are the epic's feel:
 *  - **Diminishing returns without a cap.** The 8th body adds a third of what the 1st does, so
 *    piling bodies on is self-punishing and no rule has to say "at most N".
 *  - **The best worker leads at full weight.** Your Mason runs the site and the rest fetch and
 *    carry — legible without a rule that says so.
 */
function memberRates(multipliers: number[]): number[] {
	const byCompetence = multipliers.map((_, i) => i).sort((a, b) => multipliers[b] - multipliers[a]);
	const rates = new Array<number>(multipliers.length);
	byCompetence.forEach((i, k) => (rates[i] = multipliers[i] / Math.sqrt(k + 1)));
	return rates;
}

/** How much effort a crew delivers per second, all together. */
export function crewRate(multipliers: number[]): number {
	return memberRates(multipliers).reduce((sum, r) => sum + r, 0);
}

/**
 * When a crew finishes a build, and how well they build it. Pure and database-free like `accrue`
 * and `population`, so the four feel invariants are assertions in `npm test` rather than something
 * felt for in a browser.
 *
 * A build needs `buildSeconds` of effort. Members arrive at their own times (they walk from their
 * own tiles), so the site's rate is piecewise-constant, stepping up as each one lands — and the
 * weighting is re-applied among **whoever is present**, not among the whole crew. That matters:
 * ranked against absent betters, an early arrival would dawdle at half pace on an empty site, and
 * adding a body could make a build slower. Ranking the present keeps it monotone.
 *
 * `arrivesAtSeconds` and the returned `seconds` are both measured from the order, so the answer is
 * the whole clock — travel included — and the caller stamps one `complete_at` from it. Every
 * arrival is already known at order time, so this is solved **once** and never revisited: nothing
 * in the resolve loop has to recompute a build's schedule.
 *
 * Quality is the effort-weighted mean of the members' own multipliers — you get out the average of
 * whoever actually did the work. A member who arrives after the last stone is laid delivers zero
 * effort and therefore has zero influence, with no special case to write it.
 *
 * A one-member crew is exactly the old arithmetic: `arrivesAt + buildSeconds / multiplier`, quality
 * `multiplier`. Solo builds keep the numbers they had.
 */
export function crewBuild(
	members: { multiplier: number; arrivesAtSeconds: number }[],
	buildSeconds: number
): { seconds: number; quality: number } {
	// An operation is its crew; a crewless one is a corrupt call, not a game rule (the writer
	// refuses an order with nobody on it long before this).
	if (members.length === 0) throw new Error('crewBuild needs at least one member');

	const crew = [...members].sort((a, b) => a.arrivesAtSeconds - b.arrivesAtSeconds);
	const effort = new Array<number>(crew.length).fill(0);
	let remaining = buildSeconds;
	let t = crew[0].arrivesAtSeconds;
	let arrived = 0;
	let present: number[] = [];

	while (remaining > 0) {
		while (arrived < crew.length && crew[arrived].arrivesAtSeconds <= t) present.push(arrived++);
		const rates = memberRates(present.map((i) => crew[i].multiplier));
		const rate = rates.reduce((sum, r) => sum + r, 0);
		// This phase ends when the next member lands, or when the work does — whichever first.
		const untilNext = arrived < crew.length ? crew[arrived].arrivesAtSeconds - t : Infinity;
		const untilDone = remaining / rate;
		const span = Math.min(untilDone, untilNext);
		present.forEach((i, k) => (effort[i] += rates[k] * span));
		t += span;
		// Subtracting `rate * span` instead would leave a float crumb behind and spin one more
		// zero-length phase; the work is done when the span that finishes it is the shorter one.
		if (untilDone <= untilNext) break;
		remaining -= rate * untilNext;
	}

	const quality = effort.reduce((sum, e, i) => sum + e * crew[i].multiplier, 0) / buildSeconds;
	return { seconds: t, quality };
}

// A trip, as walked: the tiles crossed and how long the whole thing takes. `path` is row-major tile
// indices, origin first and destination last, so it is one flat array of small ints on the wire and
// one lookup away from coordinates on either side.
export type Route = { path: number[]; seconds: number };

export type TravelLeg = {
	/** Row-major tile indices — see `Route.path`. */
	path: number[];
	startedAt: string;
	travelDoneAt: string;
};

// A binary min-heap of [cost, node], private to `route`. A sorted-array queue would make Dijkstra
// O(n²) over 2304 tiles, which is measurable on an estimate that re-quotes as you type.
function heapPush(heap: [number, number][], item: [number, number]): void {
	heap.push(item);
	let i = heap.length - 1;
	while (i > 0) {
		const parent = (i - 1) >> 1;
		if (heap[parent][0] <= heap[i][0]) break;
		[heap[parent], heap[i]] = [heap[i], heap[parent]];
		i = parent;
	}
}

function heapPop(heap: [number, number][]): [number, number] {
	const top = heap[0];
	const last = heap.pop()!;
	if (heap.length) {
		heap[0] = last;
		let i = 0;
		for (;;) {
			const left = 2 * i + 1;
			const right = left + 1;
			let small = i;
			if (left < heap.length && heap[left][0] < heap[small][0]) small = left;
			if (right < heap.length && heap[right][0] < heap[small][0]) small = right;
			if (small === i) break;
			[heap[small], heap[i]] = [heap[i], heap[small]];
			i = small;
		}
	}
	return top;
}

/**
 * The route a body actually walks, and how long it takes — cheapest total time, not shortest
 * distance. This is what makes terrain a *decision* rather than a tax: a worker walks around a lake
 * instead of swimming it, takes the pass rather than the peak, and (once roads exist) prefers the
 * road because a road is a cheap tile.
 *
 * It replaced a straight line sampled for cost. That model could only ever charge for the ground
 * between two points; it could not choose different ground, so no road anybody built would have been
 * walked on unless it happened to lie along the line.
 *
 * Dijkstra over the tile grid, eight-way, with each step costing its own length (1 or √2) times the
 * mean of the two tiles' movement costs, over `speed`. Averaging the pair rather than charging the
 * tile you land on is what keeps A→B and B→A identical — the same reason the old midpoint sampling
 * was symmetric, and the estimate and the order it turns into are two separate calls that must agree
 * exactly.
 *
 * No heuristic, deliberately: A* would want a lower bound on any tile's cost, and the day a road or
 * a bridge undercuts that bound the routes go quietly suboptimal. Dijkstra stays exact, and it
 * early-exits the moment the destination is settled.
 *
 * `best`/`cameFrom`/`settled` below are typed arrays sized `gridSize²`, same as before — but
 * allocated **once**, lazily, at module scope (`ensureRouteBuffers`), and reused call to call rather
 * than rebuilt every time. That reuse is the fix: the arrays themselves were never the cost (a 1024²
 * `Float64Array` allocates in well under a millisecond, memory the OS hands back zeroed for free);
 * the cost the ticket measured — 15 ms corner-to-corner at 256×256, 329 ms at 1024×1024 — was
 * `best.fill(Infinity)`, a full pass writing every one of a million cells *before the search touches
 * any of them*, on every call, so a five-tile walk to the next building still paid to reset the
 * whole map. `callId`/`bestStamp`/`settledStamp` replace that reset with a generation counter: a
 * cell's `best`/`settled` value only counts if its stamp equals this call's id, so "cleared" is one
 * integer increment regardless of grid size, and a cell nothing touches costs nothing to skip. A
 * `Map`/`Set` version of this (tried first) removed the same reset cost but paid it back and more in
 * per-cell overhead — hashing and boxing on every relaxation — which loses badly on the very cases
 * that motivate a 1024² world: a route spanning a realm's own mature reach (radius 95, ~28,000 cells)
 * measured ~100 ms with `Map`/`Set` against ~30 ms for grid-sized arrays, the exact regression this
 * function exists to avoid. Stamped arrays keep the array's per-cell speed *and* drop the reset cost,
 * so short walks and long ones both get faster, not one at the other's expense. `cameFrom` needs no
 * stamp of its own: every cell reachable by walking it backwards from `goal` was necessarily written
 * in *this* call (each cell on the path is the goal, or the predecessor of a cell already known to be
 * fresh), so the backtrack loop's own stop condition — `node !== start` — is what makes reading a
 * stale array safe without checking it. Deliberately not a bounding rectangle around origin and
 * destination (the other option considered): that changes what a route *is* whenever the true
 * cheapest path needs to leave the box (a detour around water or a mountain range wider than the
 * margin), which is a correctness risk for the sake of speed on a case this project's own realms
 * don't reach into by more than their own reach radius anyway. This keeps the exact same Dijkstra,
 * over exactly the same graph, so every route it returns is byte-identical to before — verified
 * against the old array implementation directly, not just asserted.
 *
 * `cost` takes *integer tile coordinates* and returns that tile's movement cost. Required rather than
 * defaulted, because a default of 1 would hand terrain-free timings back to a caller that forgot to
 * pass terrain, silently.
 *
 * **The shared buffers are safe only because this function is synchronous.** They live at module
 * scope, so two overlapping calls would write each other's search — but a synchronous function
 * cannot overlap another on one event loop, and a serverless instance runs one. Nothing here awaits,
 * and nothing here may start: putting an `await` anywhere inside this function, or moving the search
 * onto a worker, silently turns two concurrent build orders into one corrupted route with no error
 * to notice. If this ever needs to yield, the buffers have to become per-call again — and the
 * generation-stamp trick still works, it just moves into an allocated-per-call object.
 *
 * ponytail: every tile is passable — expensive, never forbidden — which is why this has no
 * unreachable case to report. An impassable tile (a cliff, a wall) would need `cost` to return
 * Infinity and this to answer "no route" rather than throwing.
 */
let routeCapacity = 0;
let routeBest: Float64Array;
let routeBestStamp: Int32Array;
let routeCameFrom: Int32Array;
let routeSettledStamp: Int32Array;
let routeCallId = 0;

/**
 * How far outside the origin-destination bounding box the search is allowed to look.
 *
 * **This is what stops the buffers being world-sized.** They used to be `gridSize²`, which was a
 * 1 MB allocation at 256×256 and is **955 MB** at 6912×6912 — enough to kill a lambda on the first
 * build order anybody places. Deliberately not done before, and the reasoning is on `route` below:
 * a bounding box changes what a route *is* whenever the true cheapest path needs to leave it.
 *
 * What makes it safe now is that it is not a tight box. Every journey this function is ever asked
 * for happens inside one realm's sphere of influence — the server refuses anything else with
 * OUTSIDE_REACH before routing — so origin and destination are at most `MATURE_REACH_RADIUS * 2`
 * apart, and padding the box by a further full reach radius on every side leaves room for a detour
 * around any lake or range that fits inside a realm. The worst case is a 552-tile span padded to
 * 828, which is 686,000 cells: 13 MB rather than 955.
 *
 * ponytail: a route whose genuinely cheapest path leaves that margin comes back longer than optimal
 * rather than wrong — it is still a real, walkable, correctly-timed route over the same graph. Widen
 * this the day something legitimately routes further than a realm's own reach.
 */
const ROUTE_MARGIN = MATURE_REACH_RADIUS;

/** Grows the module-scope route buffers to at least `cells`, never shrinks. Values from a smaller
 * call never leak into a bigger one — every read below is gated on `routeCallId`, not on array
 * length — so growing mid-life is just "the buffer happens to be bigger now", nothing to reset. */
function ensureRouteBuffers(cells: number): void {
	if (routeCapacity >= cells) return;
	routeCapacity = cells;
	routeBest = new Float64Array(cells);
	routeBestStamp = new Int32Array(cells);
	routeCameFrom = new Int32Array(cells);
	routeSettledStamp = new Int32Array(cells);
}

export function route(
	originX: number,
	originY: number,
	destX: number,
	destY: number,
	speed: number,
	cost: (x: number, y: number) => number,
	gridSize: number
): Route {
	// Ordering a build on the body's own tile: a one-tile path, no time. The client's travelFraction
	// reads a zero-length leg as arrived.
	if (originX === destX && originY === destY)
		return { path: [originY * gridSize + originX], seconds: 0 };

	// The search window — see ROUTE_MARGIN. Every index below is *local to this window*; only the
	// returned path is converted back to the global row-major indices the rest of the codebase uses.
	const x0 = Math.max(0, Math.min(originX, destX) - ROUTE_MARGIN);
	const y0 = Math.max(0, Math.min(originY, destY) - ROUTE_MARGIN);
	const x1 = Math.min(gridSize - 1, Math.max(originX, destX) + ROUTE_MARGIN);
	const y1 = Math.min(gridSize - 1, Math.max(originY, destY) + ROUTE_MARGIN);
	const w = x1 - x0 + 1;
	const h = y1 - y0 + 1;
	const start = (originY - y0) * w + (originX - x0);
	const goal = (destY - y0) * w + (destX - x0);

	ensureRouteBuffers(w * h);
	const best = routeBest;
	const bestStamp = routeBestStamp;
	const cameFrom = routeCameFrom;
	const settledStamp = routeSettledStamp;
	const callId = ++routeCallId;

	best[start] = 0;
	bestStamp[start] = callId;
	const heap: [number, number][] = [[0, start]];

	while (heap.length) {
		const [soFar, node] = heapPop(heap);
		// The stale copy of a node whose cost improved after it was pushed.
		if (settledStamp[node] === callId) continue;
		settledStamp[node] = callId;
		if (node === goal) break;

		const lx = node % w;
		const x = lx + x0;
		const y = (node - lx) / w + y0;
		const here = cost(x, y);
		for (let dy = -1; dy <= 1; dy++) {
			for (let dx = -1; dx <= 1; dx++) {
				if (!dx && !dy) continue;
				const nx = x + dx;
				const ny = y + dy;
				if (nx < x0 || ny < y0 || nx > x1 || ny > y1) continue;
				const next = (ny - y0) * w + (nx - x0);
				if (settledStamp[next] === callId) continue;
				const step = ((dx && dy ? Math.SQRT2 : 1) * ((here + cost(nx, ny)) / 2)) / speed;
				const soFarNext = soFar + step;
				const knownBest = bestStamp[next] === callId ? best[next] : Infinity;
				if (soFarNext >= knownBest) continue;
				best[next] = soFarNext;
				bestStamp[next] = callId;
				cameFrom[next] = node;
				heapPush(heap, [soFarNext, next]);
			}
		}
	}

	// Unreachable is impossible while every tile is passable (see the ponytail note), so this is a
	// corrupt grid rather than a game rule — the same reading `readWorld` gives a hole in the map.
	const goalCost = bestStamp[goal] === callId ? best[goal] : Infinity;
	if (!Number.isFinite(goalCost))
		throw new Error(`no route from (${originX}, ${originY}) to (${destX}, ${destY})`);

	// Back to global row-major on the way out: the window is this function's private business, and
	// every caller — stored operation paths, the client's `positionAt` — reads `y * GRID_SIZE + x`.
	const global = (node: number) => {
		const lx = node % w;
		return ((node - lx) / w + y0) * gridSize + lx + x0;
	};
	const path = [global(goal)];
	// Stops on `start` by identity, not by a sentinel in `cameFrom` — see the doc comment above for
	// why every cell on this walk is guaranteed fresh without one.
	for (let node = cameFrom[goal]; node !== start; node = cameFrom[node]) path.push(global(node));
	path.push(global(start));
	path.reverse();
	return { path, seconds: Math.ceil(goalCost) };
}

// The four sides a road can join, clockwise from north, as bits. Clockwise matters: the bit order is
// also the order the arms are drawn in, so an arm's rotation is just its index × 90°.
export const ROAD_SIDES = [
	{ bit: 1, dx: 0, dy: -1, degrees: 0 },
	{ bit: 2, dx: 1, dy: 0, degrees: 90 },
	{ bit: 4, dx: 0, dy: 1, degrees: 180 },
	{ bit: 8, dx: -1, dy: 0, degrees: 270 }
] as const;

/** Both straights, for the override picker: north–south, and east–west. */
const NORTH_SOUTH = 1 | 4;
const EAST_WEST = 2 | 8;

/**
 * Which arms a road tile draws — the auto-shape from its neighbours, narrowed by the player's stored
 * override. Fifteen sprites' worth of shape from one rule, so a road laid next to a road becomes a
 * corner or a crossing without anybody choosing an orientation, which is the bit Lands of Lords makes
 * you do by hand.
 *
 * The override is **intersected**, never unioned: a player can hide an arm at a junction, and cannot
 * draw one to a tile that has no road on it. That is also what makes it self-healing — pave over a
 * junction's northern arm, tear that road up later, and the override quietly stops claiming it rather
 * than leaving a stub pointing at grass.
 *
 * Pure and free of the payload so the shape rule is a unit test rather than something to squint at:
 * `isRoad` answers "is there a road of this kind on that tile", off-map included (false).
 */
export function roadArms(
	x: number,
	y: number,
	isRoad: (x: number, y: number) => boolean,
	stored: number | null
): number {
	let auto = 0;
	for (const side of ROAD_SIDES) if (isRoad(x + side.dx, y + side.dy)) auto |= side.bit;
	return stored === null ? auto : stored & auto;
}

/**
 * The shapes worth offering for a tile whose neighbours make `auto` — what "change road" cycles
 * through. Null first, meaning "however it joins up", then whichever straights the junction
 * contains: a crossroads can read as north–south or east–west, a T as the straight through it.
 *
 * Only junctions get a choice. A corner, a dead end or a plain through-road is already the only
 * sensible drawing of itself, and offering to restyle it would be a button that changes nothing.
 */
export function roadStyles(auto: number): (number | null)[] {
	const bits = ROAD_SIDES.filter((s) => auto & s.bit).length;
	if (bits < 3) return [null];
	return [null, ...[NORTH_SOUTH, EAST_WEST].filter((straight) => (auto & straight) === straight)];
}

/** How far along the travel leg we are at `nowMs`, clamped to [0, 1]. */
export function travelFraction(leg: TravelLeg, nowMs: number): number {
	const start = Date.parse(leg.startedAt);
	const end = Date.parse(leg.travelDoneAt);
	// Ordering a build on the character's own tile gives a zero-length leg — treat as arrived
	// rather than dividing by zero.
	if (end <= start) return 1;
	return Math.min(1, Math.max(0, (nowMs - start) / (end - start)));
}

/**
 * Where a body is right now: how far along its route the clock has carried it. Derived, never
 * stored — the server does not tick intermediate positions.
 *
 * ponytail: spread evenly along the route by *distance*, not by each tile's movement cost. So a
 * route that mixes fast and slow ground draws the body a little ahead of itself on the slow part and
 * a little behind on the fast — it still leaves and arrives on the second, and the error is worst in
 * the middle and zero at both ends.
 *
 * Roads widened this: half a route on paving at 0.4 and half on meadow at 1.0 is a real difference
 * in pace that the drawing flattens, up to about a tile out at the midpoint. Fixing it means putting
 * every terrain's movement cost on the wire (deliberately absent — nothing on the client estimates
 * travel) and giving this a cost lookup, at which point it is exact. Worth doing the day somebody
 * notices a body sauntering down a road; not before.
 */
export function positionAt(
	leg: TravelLeg,
	nowMs: number,
	gridSize: number
): { x: number; y: number } {
	const points = leg.path.map((i) => ({ x: i % gridSize, y: Math.floor(i / gridSize) }));
	if (points.length === 1) return points[0];

	const steps = points.slice(1).map((p, i) => Math.hypot(p.x - points[i].x, p.y - points[i].y));
	let want = steps.reduce((sum, s) => sum + s, 0) * travelFraction(leg, nowMs);
	for (let i = 0; i < steps.length; i++) {
		if (want > steps[i] && i < steps.length - 1) {
			want -= steps[i];
			continue;
		}
		const t = steps[i] > 0 ? Math.min(1, want / steps[i]) : 1;
		return {
			x: points[i].x + (points[i + 1].x - points[i].x) * t,
			y: points[i].y + (points[i + 1].y - points[i].y) * t
		};
	}
	return points[points.length - 1];
}

/**
 * The building types that may be placed on a given terrain — the one rule authored once and
 * consumed twice: the server gate refuses anything not in this set, and `readWorld` ships it per
 * terrain type as the wire allow-list so the client's menu offers exactly what the writer permits.
 *
 * Three cases, and its empty result subsumes the old bare `buildable` check (unbuildable ground
 * yields `[]`, so every type fails the gate there):
 *  - **Unbuildable ground** (Mountain, Water) → `[]`.
 *  - **A deposit** (Stone outcrop, Clay pit, Iron vein) → only the one extractor that takes its
 *    yield (Stone ⇒ Quarry), or `[]` when no extractor exists yet (Clay, Iron have none).
 *  - **Plain buildable ground** → every type *except* an extractor, so a Quarry can't squat on a
 *    meadow — and except a type the catalog itself marks not player-buildable (the Marketplace),
 *    which is placed once at realm creation and never offered again.
 *
 * Pure and database-free — the caller passes the catalogs it already holds — so the terrain-menu
 * rule is pinned in `npm test` rather than only felt through the browser.
 */
export function eligibleTypeIds(
	terrain: { buildable: boolean; isDeposit: boolean; yieldsResourceId: number | null },
	buildingTypes: { id: number; playerBuildable: boolean }[],
	resources: { id: number; requiresBuildingTypeId: number | null }[]
): number[] {
	if (!terrain.buildable) return [];
	// The types that are somebody's extractor — never offered on plain ground.
	const extractors = new Set(
		resources.map((r) => r.requiresBuildingTypeId).filter((id): id is number => id !== null)
	);
	if (terrain.isDeposit) {
		const yielded = resources.find((r) => r.id === terrain.yieldsResourceId);
		const extractor = yielded?.requiresBuildingTypeId ?? null;
		return extractor !== null ? [extractor] : [];
	}
	return buildingTypes.filter((t) => t.playerBuildable && !extractors.has(t.id)).map((t) => t.id);
}

/**
 * Is (x, y) inside a reach circle? Euclidean, not the grid's own eight-way step distance — the
 * circle a canvas `arc()` draws and the circle the server gate enforces have to be the same
 * arithmetic, or the line drawn and the line enforced could disagree. Exactly on the radius counts
 * as inside: a boundary tile is *in* your reach, not the first tile past it.
 *
 * Takes the circle as one nullable value rather than three separate arguments — a caller with no
 * reach loaded yet (the world hasn't arrived) has nothing to be inside, which this answers as
 * `false` rather than making every call site null-check first.
 */
export function withinReach(
	x: number,
	y: number,
	reach: { x: number; y: number; radius: number } | null
): boolean {
	return reach !== null && Math.hypot(x - reach.x, y - reach.y) <= reach.radius;
}

/**
 * The reach radius a settlement has *earned* at this population — the milestone lookup itself,
 * pure so it is the thing `npm test` actually runs. The write side of the ratchet is one SQL
 * keyword (`GREATEST(reach_radius, reachFor(...))` in world.server.ts's `resolveWorld`); this
 * function is the arithmetic behind that number, tested here rather than only trusted there.
 *
 * The highest threshold met wins, not the last one in the array — `milestones` is seeded content
 * (VISION #10) and nothing here assumes it arrives in population order. Below every threshold is
 * `0`, not the lowest milestone's radius: a settlement that hasn't reached the first rung hasn't
 * earned any reach yet.
 */
export function reachFor(
	population: number,
	milestones: { population: number; radius: number }[]
): number {
	let radius = 0;
	for (const m of milestones) if (population >= m.population) radius = Math.max(radius, m.radius);
	return radius;
}
