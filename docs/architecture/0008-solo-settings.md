# ADR 0008 — Player preferences and site defaults

**Proposed for release · 16 December 2026**. Implemented and exercised locally. Production is unchanged.

## Context and decision

The static game already has optional device profiles and a separate Friends Worker. A shared game URL selects a route. A player may still adjust the current round without a profile. Profile → Game settings saves the starting values for each of 12 solo games in this browser. Daily Five and room configurations remain independent.

The settings editor and Worker share the allowlist in `src/settings.mjs`. The controller applies personal values ahead of published defaults. Without either, the game uses its normal setup, including remembered challenge choices. Explicit reset follows published or original defaults. Existing rounds and manually edited setups ignore late site responses. If storage fails, changes stay in memory. Switching profiles on a challenge setup reopens the matching history. Local players are selectable by anyone sharing the browser. They have no administrative privileges.

## Alternatives and consequences

Putting preferences in a URL would include them in links. A local owner flag could be changed by any visitor. The existing Worker instead accepts authenticated owner updates and exposes a read-only copy of current defaults. The browser makes one asynchronous read per hosted page load. The portable game uses local settings only. Changes to the site defaults take effect on subsequent loads. The owner page holds authorization in memory until reload or sign-out. Use a private browser session on a shared computer.

Custom timers accept 5–120 whole seconds. The three five-question games also support 3 and 10. Nonstandard timings and lengths use separate best categories. Legacy bests keep their keys. Shared device history for the original games is unchanged. Challenge Friends supports its original 10, 15, 20 and 30 second clocks, so other solo timers omit that replay action.

## Affected systems and migration

1. Apply [the additive D1 migration](../../multiplayer-server/drizzle/0001_game_defaults.sql) to the Friends database. Sites applies this schema-only migration on deployment. The first authenticated save initializes the row.
2. Configure Worker secrets `SETTINGS_USER` and `SETTINGS_PASSWORD` in the hosting environment. Use an ASCII user ID without a colon and a randomly generated ASCII password of at least 32 characters. Keep both out of the static files, repository and URLs. Missing credentials disable owner access.
3. For the GitHub implementation, build the Worker from the full checkout with `npm --prefix multiplayer-server run build`. Its imports include the shared frontend schema and border checks. The production Sites repository has separate room security updates. Preserve its room code and copy the settings schema and geography helpers into its shared directory when updating the settings handler. Verify that GET /settings returns defaults and a version and that unauthenticated POST /owner/settings fails. The owner endpoint limits requests to 12 per IP per minute. A revision conflict requires a fresh sign-in.
4. Deploy the updated static game including owner.html, src/owner.js, src/settings-editor.js and src/settings.mjs. Serve modules with a JavaScript MIME type. Open `/country-memory-map/owner.html` over HTTPS, sign in, select a game and publish. Check in a fresh guest browser and an existing profile. Use Restore original defaults to clear one game's published values.

## Rollback and verification

Disable owner writes by removing the Worker credentials. Restore the previous frontend and Worker together. Retain the D1 row and local keys. The previous challenge reader may treat a record containing new score categories as session-only until the new reader returns. Do not clear player storage. See the [local verification record](../exec-plans/completed/2026-12-16-settings.md). Live deployment, device testing and assistive technology checks are separate.
