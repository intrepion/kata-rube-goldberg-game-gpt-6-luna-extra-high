# Extended authored coverage

From the repository root, install the pinned dependencies with `npm ci`, then install the matching Chromium with `npx playwright install --only-shell chromium`. Run:

```sh
npm test
node .github/coverage/extended.mjs
```

If Chromium is already provisioned, set `LONG_WAY_AROUND_CHROMIUM` to its executable path. The report runs the existing baseline and then checks canvas resize, unknown parts, editing while running, and overlapping-body collisions on both the shipped and instrumented pages over loopback HTTP. Its extended summary is the union of hits in the full authored `src/game.ts`; generated JavaScript, markup, and test tooling are not counted. This command is opt-in, has no coverage threshold, and does not change CI or what Pages publishes.

The extended scenarios also check editing while physics is active, keyboard
selection, restarting after the bell, fixed-body and centered contacts, and
missing canvas markup. Set `COVERAGE_LOCAL_SANDBOX=1` on a host that supports
Chromium sandboxing and optionally set `COV_REPORT` to save an Istanbul map.
