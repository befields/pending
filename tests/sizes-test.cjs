// Phone, tablet, laptop and big screen: nothing spills sideways, every node label is on screen,
// buttons are big enough to tap, and the 3D board draws. Writes shots/ for a look.
const fs = require('fs');
const path = require('path');
const { launch, check, done, open, waitFrames, SHOTS } = require('./lib.cjs');
const SIZES = { a: [[375, 812], [768, 1024]], b: [[1280, 800], [1920, 1080]] };
(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await launch();
  for (const [w, hgt] of SIZES[process.argv[2] || 'a'].concat(process.argv[2] ? [] : SIZES.b)) {
    const page = await open(browser, { width: w, height: hgt });
    const tag = `${w}x${hgt}`;
    await waitFrames(page, 5);
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1 || document.querySelector('#ui').scrollWidth > innerWidth + 1);
    check(!(await overflow()), `${tag} title: no sideways scroll`);
    await page.screenshot({ path: path.join(SHOTS, `size-title-${tag}.png`) });
    for (const id of ['1-1', '4-4', 'F']) {
      await page.evaluate((i) => window.__pending.start(i), id);
      await page.waitForTimeout(500);
      check(!(await overflow()), `${tag} ${id}: no sideways scroll`);
      const small = await page.evaluate(() => [...document.querySelectorAll('.hud-bottom .btn, .hud-top button, .rack-tag')].filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && (r.height < 32 || r.width < 32); }).length);
      check(small === 0, `${tag} ${id}: tap targets at least 32 px`);
      await waitFrames(page, (await page.evaluate(() => window.__pending.frames())) + 3);
      const nodes = await page.evaluate(() => [...document.querySelectorAll('.rack-tag')].map((n) => { const r = n.getBoundingClientRect(); return r.width > 0 && r.right <= innerWidth + 1 && r.left >= -1 && r.top >= 0 && r.bottom <= innerHeight; }));
      check(nodes.length > 0 && nodes.every(Boolean), `${tag} ${id}: every node label is on screen`);
      await page.screenshot({ path: path.join(SHOTS, `size-${id}-${tag}.png`) });
    }
    const f0 = await page.evaluate(() => window.__pending.frames());
    await page.waitForTimeout(600);
    check((await page.evaluate(() => window.__pending.frames())) > f0, `${tag}: the board keeps drawing`);
    await page.close();
  }
  await browser.close();
  done();
})();
