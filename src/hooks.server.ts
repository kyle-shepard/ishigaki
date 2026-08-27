import type { Handle } from '@sveltejs/kit';
import { ensurePlayer } from '$lib/features/world/world.server';

// Exported so the new-game route clears the same cookie this sets, rather than repeating
// the name and the path and hoping they stay in step.
export const PLAYER_COOKIE = 'pid';
const ONE_YEAR = 60 * 60 * 24 * 365;

/**
 * **Single-player: there is one realm, and this cookie only remembers whether you have seen it.**
 * `ensurePlayer` ignores the id it is handed and returns the one realm in the database (creating
 * it on first run), so the cookie no longer decides *which* world you get — it decides whether a
 * fresh world is announced as a reset or as a first visit.
 *
 * That is the whole of what identity means here, and it is why the ponytail note this comment
 * used to carry — every cookie-less request to `/api/*` minting another three-row world, unbounded
 * under a bot — is simply gone rather than deferred: there is nothing left to mint.
 *
 * Still scoped to `/api/`: the page itself needs no player to render, and a request that never
 * reaches the API is a crawler, a favicon, or a preflight.
 */
export const handle: Handle = async ({ event, resolve }) => {
	if (!event.url.pathname.startsWith('/api/')) return resolve(event);

	const claimed = Number(event.cookies.get(PLAYER_COOKIE));
	const { playerId, worldReset } = await ensurePlayer(
		Number.isInteger(claimed) && claimed > 0 ? claimed : null
	);

	// Re-set every time rather than only on creation: this slides the expiry forward, so an
	// active player doesn't lose their realm to a cookie that quietly aged out.
	event.cookies.set(PLAYER_COOKIE, String(playerId), {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: !event.url.hostname.includes('localhost'),
		maxAge: ONE_YEAR
	});

	event.locals.playerId = playerId;
	event.locals.worldReset = worldReset;
	return resolve(event);
};
