# Multiplayer invite repair

Requested change and workstreams — restore code and link joins, reduce waiting and verify production. Multiplayer, mobile UX, QA and deployment.
Routes and consumers — multiplayer setup, invite preview, room transport and public Worker. Live preview returns playerCount and readyCount. Local server previously returned a roster. Both UI paths read players.length and crashed.
Gameplay, persistence, map and globe — preserve room rules, scores, sessions, URLs, database schema and renderers.
Mobile and accessibility — announce lookup and join progress. Retain Enter submission, focus, name and refresh controls.
Performance — overlap independent rate and room reads. Avoid room writes for unchanged polls between presence updates.
Migration risk — low, no data migration. Preserve live anonymous privacy and separate hosted room implementation.
Rollback — restore Sites v12 independently if necessary. Retain the preview-compatible UI when reverting performance changes.
Required QA — both server suites, frontend tests, isolated browser sessions, live code, link, ready and close.
Architecture risk — Level A, protected multiplayer boundary.

Local verification — 226 repository checks and 28 tests against the separate Sites source passed. Three isolated Chrome sessions used a direct URL and a manual code, readied up, started a match and verified a correct answer on the host scoreboard. The hosted Worker retains its existing security changes and uses the polling optimizations from the development server.
