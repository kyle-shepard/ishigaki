import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},

			// There is no deploy. The game runs on the machine it is played on, against a local
			// PostgreSQL service — see CLAUDE.md. adapter-node is what `npm run build` produces:
			// a plain `node build` server, no platform between the code and the database.
			//
			// This was adapter-vercel while the game was hosted. Nothing about the app needed
			// Vercel; the adapter was the only line that did, which is why unhosting it is one
			// import. Pinned rather than adapter-auto for the same reason it always was: auto
			// resolves the adapter mid-build, so the build isn't reproducible.
			adapter: adapter(),

			// ponytail: kept, though a single-player local game can no longer have a client
			// running against an API that has moved out from under it — you restart the server
			// yourself. It costs one poll of a static manifest and it is the honest behaviour
			// if this is ever served to anyone again. Delete it if the poll ever annoys you.
			version: { pollInterval: 30_000 },

			typescript: {
				config: (config) => {
					config.include.push('../drizzle.config.ts');
				}
			}
		})
	]
});
