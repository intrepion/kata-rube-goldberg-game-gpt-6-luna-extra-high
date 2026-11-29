# Long Way Around

## Play online

[Play Long Way Around](https://intrepion.github.io/kata-rube-goldberg-game-gpt-6-luna-extra-high/) — free, playable in your browser.

A self-contained Rube Goldberg physics sandbox. Arrange the marble, dominoes, blocks, ramps, springboards, and bumpers in a 2D workshop, then run the simulation and see what happens.

## Play

Open `index.html` in a modern browser. Drag parts from the tray into the workshop, or tap a part and tap the scene on a touchscreen. While paused, drag placed objects to reposition them. Select an object and press `R` to rotate it; press `Delete` to remove it. Press `Space` or **Run physics** to simulate, **Reset run** to restore the last arrangement, and **Starter layout** to restore the original machine. The gravity slider changes the simulated acceleration.

The simulator is self-contained and needs no installation, build step, or external libraries.

## Development

Edit the game logic in `src/game.ts`. Run `npm ci` and `npm run build` to regenerate the classic script inside `index.html` without changing the surrounding page. Run `npm test` to type-check, confirm the embedded script is up to date, and verify the existing arcade metadata. Commit the regenerated HTML with the source changes; direct file and GitHub Pages play still need no build.

## Coverage

After `npm ci`, install the pinned Playwright Chromium with `npx playwright install chromium` (use `--with-deps` on Linux if system browser dependencies are missing). Run `npm run coverage` to run the workshop in Chromium and print a JSON report of authored TypeScript lines, functions, statements, and branch alternatives. Set `LONG_WAY_AROUND_CHROMIUM` to an existing Chromium executable to use it instead.

The report counts the full `src/game.ts` game source, with Istanbul counters inserted before TypeScript compilation. It serves the instrumented page from loopback in memory, leaving the checked-in HTML and screenshot evidence unchanged. The browser checks building, editing, physics, pause, reset, and winning. Coverage is report-only; no minimum or CI gate is applied.

## Arcade metadata

See [docs/arcade-metadata.md](docs/arcade-metadata.md) for the game-owned manifest and screenshot provenance.
