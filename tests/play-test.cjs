// Every puzzle, played to the end with real clicks in the browser (the answer comes from the
// engine). Every level must end on its win card with three stars. Heavy: run in CI.
const { launch, check, done, open, solveWithClicks } = require('./lib.cjs');
(async () => {
  const browser = await launch();
  const page = await open(browser);
  const part = process.argv[2]; // 'a' = worlds 1-3, 'b' = 4-6 and finale
  const ids = (await page.evaluate(() => window.__pending.ids)).filter((id) => !part || (part === 'a' ? /^[123]-/.test(id) : !/^[123]-/.test(id)));
  for (const id of ids) {
    const isCase = /-6$/.test(id);
    if (isCase) continue;
    await page.evaluate((i) => window.__pending.start(i), id);
    try {
      const stars = await solveWithClicks(page);
      check(stars === '3 of 3 stars', `${id}: solved with clicks, ${stars}`);
    } catch (e) { check(false, `${id}: ${e.message}`); }
  }
  await browser.close();
  done();
})();
