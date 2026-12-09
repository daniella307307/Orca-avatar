# Contributing

1. `npm install`, then `npm run dev`.
2. Keep the avatar engine pure. Decisions belong in `step()`, timers in the controller, visuals in `three/`.
3. Events carry categories, never user content. If a new field could hold text a person typed, it doesn't belong in `ActivityEvent`.
4. Before opening a PR, run `npm run typecheck && npm test && npm run build && npm run e2e`.
5. For visual changes, attach a screenshot of the floating companion and the world. `?quality=high` gives the sharpest capture.
