// Screenshots for a visual check: node tests/screens.cjs [w h] — writes shots/*.png.
const fs = require('fs');
const path = require('path');
const { launch, waitFrames, GAME_URL, SHOTS } = require('./lib.cjs');
(async () => {
  const w = +process.argv[2] || 1280, hgt = +process.argv[3] || 800;
  fs.mkdirSync(SHOTS, { recursive: true });
  const b = await launch();
  const page = await b.newPage({ viewport: { width: w, height: hgt } });
  const errs = []; page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await page.goto(GAME_URL); await waitFrames(page, 10);
  await page.waitForTimeout(1500);
  const shot = (n) => page.screenshot({ path: path.join(SHOTS, `${n}-${w}x${hgt}.png`) });
  await shot('title');
  await page.evaluate(() => window.__pending.basics()); await page.waitForTimeout(1200); await shot('basics-1');
  for (let i = 2; i <= 4; i++) { await page.click('.card.basics .btn.primary'); await page.waitForTimeout(1400); await shot(`basics-${i}`); }
  await page.evaluate(() => window.__pending.start('1-1')); await page.waitForTimeout(1200); await shot('guided-1-1');
  await page.evaluate(() => window.__pending.intro('1-2')); await shot('intro');
  for (const id of (process.argv[4] || '1-2,4-3,5-4,6-2').split(',')) {
    await page.evaluate((i) => window.__pending.start(i), id); await page.waitForTimeout(900);
    // place part of the answer so the racks have pods
    await page.evaluate(() => { const v = window.__pending.view; const p = v.play; for (let k = 0; k < 3; k++) { const hnt = p.hint(); if (hnt && !hnt.undo) p.tryPlace(hnt.pod, hnt.node); } v.render(); });
    await page.waitForTimeout(900); await shot(`play-${id}`);
  }
  await page.evaluate(() => window.__pending.start('1-6')); await page.waitForTimeout(300); await shot('case');
  console.log(errs.length ? errs.join('\n') : 'no errors');
  await b.close();
})();
