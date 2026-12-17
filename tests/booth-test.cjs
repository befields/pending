// Booth run: four puzzles in a row, then a review that says what the player can now do.
const { launch, check, done, open, continueDialog, solveWithClicks } = require('./lib.cjs');
(async () => {
  const browser = await launch();
  const page = await open(browser);
  await page.click('button:has-text("Booth run")');
  for (let i = 0; i < 4; i++) {
    check((await page.evaluate(() => window.__pending.screen)) === 'intro', `booth ${i + 1}: level card`);
    await page.click('.btn.primary:has-text("Start")');
    const screen = await page.evaluate(() => window.__pending.screen);
    if (screen === 'case') {
      const fixes = page.locator('.fix');
      for (let k = 0; k < (await fixes.count()); k++) { await fixes.nth(k).click(); await page.waitForTimeout(30); if (/Successfully assigned|preempts/.test(await page.locator('.case [aria-live]').innerText())) break; }
      await page.waitForSelector('.veil .stars');
      check(true, `booth ${i + 1}: case solved`);
    } else {
      const stars = await solveWithClicks(page);
      check(!!stars, `booth ${i + 1}: puzzle solved (${stars})`);
    }
    await continueDialog(page);
  }
  check((await page.evaluate(() => window.__pending.screen)) === 'review', 'booth: review at the end');
  const t = await page.locator('.card').innerText();
  check(/You can now/i.test(t) && /Go deeper/i.test(t), 'booth review: You can now… and Go deeper');
  await browser.close();
  done();
})();
