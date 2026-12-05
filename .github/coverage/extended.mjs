import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { chromium } from 'playwright';
import coverage from 'istanbul-lib-coverage';
import instrument from 'istanbul-lib-instrument';
import ts from 'typescript';
import { runCoverageScenario } from '../../scripts/coverage-scenario.mjs';

const root = new URL('../../', import.meta.url);
const filename = 'src/game.ts';
const [html, source] = await Promise.all(['index.html', filename].map(file => readFile(new URL(file, root), 'utf8')));
const instrumenter = instrument.createInstrumenter({ coverageVariable: '__longWayCoverage__', esModules: false, parserPlugins: ['typescript'] });
const code = ts.transpileModule(instrumenter.instrumentSync(source, filename), {
  compilerOptions: { module: ts.ModuleKind.None, target: ts.ScriptTarget.ES2022, strict: true },
  reportDiagnostics: true,
});
assert.deepEqual(code.diagnostics, []);
assert.doesNotMatch(code.outputText, /<\/?script(?=[\s/>])|<!--/i);
const start = '  <!-- Generated from src/game.ts; run npm run build. -->\n  <script>\n';
const end = '  </script>\n  <!-- End generated game script. -->';
const first = html.indexOf(start), last = html.indexOf(end);
assert.ok(first >= 0 && last > first && first === html.lastIndexOf(start) && last === html.lastIndexOf(end));
const instrumented = html.slice(0, first + start.length) + code.outputText + html.slice(last);
const layout = instrumenter.lastFileCoverage();
const map = coverage.createCoverageMap({});
function merge(raw) {
  assert.deepEqual(Object.keys(raw), [filename]);
  for (const kind of ['statementMap', 'fnMap', 'branchMap']) assert.deepEqual(raw[filename][kind], layout[kind]);
  map.merge(raw);
}
merge(await runCoverageScenario(instrumented));
const baseline = map.getCoverageSummary().toJSON();
const routes = new Map([['/shipped/', html], ['/instrumented/', instrumented]]);
const server = createServer((req, res) => {
  const body = routes.get(req.url);
  if (!body) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(body);
});
let browser;
try {
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await listening;
  const origin = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({ executablePath: process.env.LONG_WAY_AROUND_CHROMIUM });
  for (const route of routes.keys()) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', request => request.request().url() === origin + route ? request.continue() : request.abort());
    try {
      await page.addInitScript(() => { window.requestAnimationFrame = () => 1; });
      assert.equal((await page.goto(origin + route)).status(), 200);
      const canvas = page.locator('#scene');
      const tool = type => page.locator('[data-tool="' + type + '"]');
      const count = () => page.evaluate(() => world.length);
      const initial = await count();
      const layoutBefore = await canvas.evaluate(node => node.width);
      await page.setViewportSize({ width: 820, height: 800 });
      await page.waitForFunction(width => document.querySelector('#scene').width !== width, layoutBefore, { polling: 50, timeout: 3000 });
      assert.equal(await canvas.evaluate(node => node.width), await canvas.evaluate(node => Math.round(node.getBoundingClientRect().width * devicePixelRatio)));

      const bad = await page.evaluateHandle(() => {
        const transfer = new DataTransfer();
        transfer.setData('text/plain', 'invalid part');
        return transfer;
      });
      try {
        await canvas.dispatchEvent('drop', { dataTransfer: bad, bubbles: true });
        assert.equal(await count(), initial);
      } finally { await bad.dispose(); }
      await tool('ramp').click();
      await canvas.click({ position: { x: 200, y: 100 } });
      assert.match(await page.locator('#status-text').innerText(), /Ramp added/);
      assert.equal(await count(), initial + 1);
      const ball = await page.evaluateHandle(() => {
        const transfer = new DataTransfer();
        transfer.setData('text/plain', 'ball');
        return transfer;
      });
      try {
        await page.locator('#run-button').click();
        await canvas.click({ position: { x: 245, y: 100 } });
        await canvas.dispatchEvent('drop', { dataTransfer: ball, bubbles: true });
        assert.equal(await count(), initial + 1);
        await page.locator('#run-button').click();
        const rect = await canvas.boundingBox();
        assert.ok(rect);
        await page.locator('#canvas-wrap').dispatchEvent('drop', {
          dataTransfer: ball, bubbles: true, clientX: rect.x + 250, clientY: rect.y + 110,
        });
        assert.match(await page.locator('#status-text').innerText(), /Marble added/);
        assert.equal(await count(), initial + 2);
      } finally { await ball.dispose(); }

      // Input can place bodies inside one another. Verify actual collision responses for
      // both interior axes, pair order, and exact concentric circles before they reach resolve().
      const collisions = await page.evaluate(() => {
        const box = makeBody('crate', 440, 190);
        const ramp = makeBody('ramp', 240, 110);
        const center = makeBody('ball', 440, 190);
        const inX = makeBody('ball', 446, 190);
        const inY = makeBody('ball', 240, 110);
        const remote = makeBody('ball', 800, 220);
        const overlapping = makeBody('ball', 444, 190);
        const sameCenter = makeBody('ball', 440, 190);
        return {
          x: collision(inX, box), y: collision(inY, ramp), reverse: collision(box, inX),
          coincident: collision(center, sameCenter), overlap: collision(center, overlapping),
          separate: collision(center, remote), separateBox: collision(box, remote),
        };
      });
      assert.equal(collisions.separate, null);
      assert.equal(collisions.separateBox, null);
      for (const hit of [collisions.x, collisions.y, collisions.reverse, collisions.coincident, collisions.overlap]) {
        assert.ok(hit && hit.penetration > 0 && Number.isFinite(hit.point.x) && Number.isFinite(hit.point.y));
      }
      assert.equal(Math.abs(collisions.x.normal.x), 1);
      assert.equal(Math.abs(collisions.y.normal.y), 1);
      assert.equal(collisions.reverse.normal.x, -collisions.x.normal.x);
      assert.equal(collisions.reverse.penetration, collisions.x.penetration);
      assert.ok(collisions.overlap.penetration < collisions.coincident.penetration);
      assert.deepEqual(errors, []);
      if (route === '/instrumented/') merge(await page.evaluate(() => window.__longWayCoverage__));
    } finally { await page.close(); }
  }
} finally {
  await browser?.close();
  if (server.listening) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
}
console.log(JSON.stringify({ file: filename, baseline, extended: map.getCoverageSummary().toJSON() }, null, 2));
