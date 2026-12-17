// README screenshots: node tests/docs-shots.cjs -> docs/screenshots/*.png (convert to webp after).
const fs = require('fs');
const path = require('path');
const { launch, open, waitFrames, ROOT } = require('./lib.cjs');
const OUT = path.join(ROOT, 'docs/screenshots');
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await launch();
  const page = await open(b, { width: 1280, height: 800 });
  await waitFrames(page, 10); await page.waitForTimeout(4000);
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${n}.png`) });
  await shot('title');
  await page.evaluate(() => window.__pending.basics());
  for (let i = 0; i < 2; i++) await page.click('.card.basics .btn.primary');
  await page.waitForTimeout(2500); await shot('basics');
  await page.evaluate(() => window.__pending.start('1-1')); await page.waitForTimeout(800);
  for (let i = 0; i < 2; i++) await page.click('.coach .btn.primary');
  await page.click('[data-pod="db"]'); await page.waitForTimeout(900); await shot('guided');
  const half = async (id, n) => { await page.evaluate((i) => window.__pending.start(i), id); await page.waitForTimeout(500);
    await page.evaluate((k) => { const v = window.__pending.view; const p = v.play; for (let j = 0; j < k; j++) { const h = p.hint(); if (h && !h.undo) p.tryPlace(h.pod, h.node); } v.selected = p.queue[0]?.name ?? null; v.render(); }, n);
    await page.waitForTimeout(1200); };
  await half('4-3', 3); await shot('play');
  await half('1-2', 2);
  await page.evaluate(() => { const v = window.__pending.view; v.selected = 'api'; v.clickNode('node-c'); });
  await page.waitForTimeout(700); await shot('refused');
  // The day: users' traffic, then the drain alarm on node-2.
  await half('3-5', 20); await page.click('.actions .btn.primary');
  await page.waitForFunction(() => /Incident/.test(document.querySelector('.status')?.textContent || ''), null, { timeout: 10000 });
  await page.waitForTimeout(300); await shot('incident');
  await page.evaluate(() => window.__pending.start('1-1'));
  await page.evaluate(() => { const v = window.__pending.view; v.coach = []; const p = v.play; for (let j = 0; j < 9; j++) { const h = p.hint(); if (h && !h.undo) p.tryPlace(h.pod, h.node); } v.render(); });
  await page.click('.actions .btn.primary'); await page.waitForSelector('.veil .daystats', { timeout: 10000 }); await page.waitForTimeout(500); await shot('won');
  await page.evaluate(() => document.querySelector('.veil')?.remove());
  await page.evaluate(() => window.__pending.start('3-6')); await page.waitForTimeout(300); await shot('case');
  await page.keyboard.press('l');
  await half('5-2', 4); await shot('light');
  await b.close();
  process.exit(0);
})();
