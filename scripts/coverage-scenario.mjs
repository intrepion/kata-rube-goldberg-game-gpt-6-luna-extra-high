import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { chromium } from 'playwright';

export async function runCoverageScenario(html) {
  const path = '/long-way-around/';
  const server = createServer((request, response) => {
    if (request.url !== path) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html);
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  let browser;
  try {
    browser = await chromium.launch({ chromiumSandbox: process.env.COVERAGE_LOCAL_SANDBOX === "1", executablePath: process.env.LONG_WAY_AROUND_CHROMIUM });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const url = 'http://127.0.0.1:' + server.address().port + path;
    await page.route('**/*', route => route.request().url() === url ? route.continue() : route.abort());

    // Control elapsed animation time without replacing the game's physics or input code.
    await page.addInitScript(() => {
      let now = 1000;
      let nextFrame;
      Object.defineProperty(performance, 'now', { value: () => now });
      window.requestAnimationFrame = callback => { nextFrame = callback; return 1; };
      window.advanceSimulation = steps => {
        for (let i = 0; i < steps; i++) {
          now += 1000 / 60;
          nextFrame(now);
        }
      };
    });
    const response = await page.goto(url, { waitUntil: 'domcontentloaded' });
    assert.equal(response?.status(), 200);

    const byId = id => page.locator('#' + id);
    const advance = steps => page.evaluate(steps => window.advanceSimulation(steps), steps);
    const canvas = byId('scene');
    const status = byId('status-text');
    const expectStatus = async pattern => assert.match(await status.innerText(), pattern);
    const part = type => page.locator('[data-tool="' + type + '"]');
    const point = async (x, y) => {
      const box = await canvas.boundingBox();
      assert.ok(box);
      return { x: box.width * x / 1000, y: box.height * y / 600 };
    };
    const clickWorld = async (x, y) => canvas.click({ position: await point(x, y) });
    const place = async (type, x, y, pattern) => {
      await part(type).click();
      await clickWorld(x, y);
      await expectStatus(pattern);
    };

    await expectStatus(/Ready to tinker/);
    await byId('reset-run').click();
    await expectStatus(/Back to your build/);
    await clickWorld(50, 50);
    await page.keyboard.press('r');
    await page.keyboard.press('Delete');
    await expectStatus(/Back to your build/);

    await part('crate').click();
    await expectStatus(/Wooden block selected/);
    await part('crate').click();
    await expectStatus(/Ready to tinker/);
    await part('ramp').click();
    await page.keyboard.press('Escape');
    assert.equal(await part('ramp').getAttribute('aria-pressed'), 'false');

    await place('crate', 470, 190, /Wooden block added/);
    await page.keyboard.press('r');
    await expectStatus(/Wooden block rotated/);
    const box = await canvas.boundingBox();
    assert.ok(box);
    const from = await point(470, 190);
    const to = await point(500, 220);
    await page.mouse.move(box.x + from.x, box.y + from.y);
    await page.mouse.down();
    await page.mouse.move(box.x + to.x, box.y + to.y, { steps: 4 });
    await page.mouse.up();
    await expectStatus(/Wooden block selected/);
    const crateX = await page.evaluate(() => world.find(body => body.type === 'crate').x);
    assert.ok(Math.abs(crateX - 500) < 2);
    await page.keyboard.press('Delete');
    await expectStatus(/Wooden block removed/);
    await place('spring', 160, 475, /Springboard added/);
    await place('domino', 420, 320, /Domino added/);
    await part('bumper').dragTo(canvas, { targetPosition: await point(300, 380) });
    await expectStatus(/Bumper added/);

    await clickWorld(50, 50);
    await byId('gravity-slider').focus();
    await page.keyboard.press('ArrowRight');
    assert.match(await byId('gravity-value').innerText(), /\d+\.\d m\/s/);
    await clickWorld(50, 50);
    const scene = () => canvas.evaluate(element => element.toDataURL());
    const before = await scene();
    await page.keyboard.press('Space');
    await expectStatus(/Gravity is on/);
    await advance(16);
    assert.ok(await page.evaluate(() => world.find(body => body.type === 'ball').y > 390));
    assert.notDeepEqual(await scene(), before);
    await page.keyboard.press('r');
    await page.keyboard.press('Delete');
    await expectStatus(/Gravity is on/);
    await byId('reset-run').click();
    await expectStatus(/Back to your build/);
    assert.deepEqual(await scene(), before);

    await byId('run-button').click();
    await expectStatus(/Gravity is on/);
    await byId('run-button').click();
    await expectStatus(/Physics paused/);
    await byId('reset-layout').click();
    await expectStatus(/Ready to tinker/);
    await place('ball', 765, 510, /Marble added/);
    await byId('run-button').click();
    await advance(2);
    await expectStatus(/Ding! You hit the target/);
    assert.equal(await page.evaluate(() => won), true);

    assert.deepEqual(errors, []);
    return await page.evaluate(() => window.__longWayCoverage__);
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
}
