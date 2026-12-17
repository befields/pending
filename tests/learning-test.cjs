// What the player sees when they are wrong: real event text, a reason, the field highlighted,
// chances going down, the reset, the Why Pending? cases, the world check.
const { launch, check, done, open, continueDialog, solveWithClicks, skipCoach, pick } = require('./lib.cjs');
(async () => {
  const browser = await launch();
  const page = await open(browser);

  // New to this is the default way in.
  check((await page.locator('.seg button[aria-pressed="true"]').innerText()) === 'New to this', 'the default mode is New to this');

  // Brand new: Start here teaches the words first, then the guided level walks through one move at a time.
  await page.click('button:has-text("Start here")');
  check((await page.evaluate(() => window.__pending.screen)) === 'basics', 'Start here opens the basics before any level');
  check(/Apps run in pods/.test(await page.locator('.card.basics').innerText()), 'basics step 1 explains pods');
  await page.click('.card.basics button:has-text("All terms")');
  check((await page.locator('.veil dl.glossary dt').count()) >= 20, 'All terms opens the glossary');
  await continueDialog(page);
  for (let i = 0; i < 3; i++) await page.click('.card.basics .btn.primary');
  check(/Try the first level/.test(await page.locator('.card.basics .btn.primary').innerText()), 'the last basics step leads to the first level');
  await page.click('.card.basics .btn.primary');
  check(/New words/i.test(await page.locator('.card').first().innerText()), 'the first level card lists the new words');
  await page.click('.btn.primary:has-text("Start")');
  await page.waitForFunction(() => window.__pending.screen === 'play');
  check(/Step 1 of 7/i.test(await page.locator('.coach').innerText()), 'the guided level opens with coach step 1');
  await page.click('[data-node="node-a"]');
  check((await page.evaluate(() => window.__pending.play.cluster.placed.length)) === 0, 'off-script clicks are ignored while the coach talks');
  await page.click('.coach .btn.primary'); await page.click('.coach .btn.primary');
  check(/pick it up/i.test(await page.locator('.coach').innerText()), 'coach asks to pick up the big pod');
  const step = await page.evaluate(() => { const v = window.__pending.view; return v.coach[v.coachAt + 1]; });
  await page.click(`[data-pod="${step.pod}"]`);
  await page.click(`[data-node="${step.node}"]`);
  check(/can't take/i.test(await page.locator('.toast').innerText()), 'the planned mistake shows what went wrong');
  check((await page.locator('.hearts span.on').count()) === 5, 'the planned mistake costs no heart');
  const g = await solveWithClicks(page);
  check(g === '3 of 3 stars', `the guided level finishes with clicks (${g})`);
  check(/users served/i.test(await page.locator('.veil .daystats').innerText()), 'the win card shows the users served');
  check((await page.evaluate(() => window.__pending.view.served)) > 0, 'running pods served users after Schedule');
  check(/100%/.test(await page.locator('.veil .daystats').innerText()), 'no costly mistakes: 100% uptime');
  await page.evaluate(() => document.querySelector('.veil')?.remove());

  // 1-2: put db (requests 2 CPU) on node-b (1500m allocatable): refused with the real message.
  await page.evaluate(() => window.__pending.start('1-2'));
  await page.click('[data-pod="db"]').catch(() => {});
  if ((await page.evaluate(() => window.__pending.view.selected)) !== 'db') await page.click('[data-pod="db"]');
  await page.click('[data-node="node-b"]');
  const toast = await page.locator('.toast').innerText();
  check(toast.includes('0/1 nodes are available: 1 Insufficient cpu.'), 'refusal shows the real FailedScheduling message');
  check((await page.locator('.toast .refusal .saw').innerText()).length > 10 && (await page.locator('.toast .refusal .why').innerText()).length > 10, 'refusal says what it saw and why');
  check((await page.locator('.yaml .hl').count()) > 0, 'the field that decided is highlighted in the YAML');
  check((await page.locator('.hearts span:not(.on)').count()) === 1, 'one heart lost');
  await page.keyboard.press('Escape');
  check((await page.locator('.toast').count()) === 0, 'Esc closes the refusal');

  // Expert: one chance, the second refusal resets the level.
  await page.evaluate(() => { localStorage.setItem('pending.difficulty', '"expert"'); window.__pending.start('1-2'); });
  for (let k = 0; k < 2; k++) {
    if (k) await page.keyboard.press('Escape');
    if ((await page.evaluate(() => window.__pending.view.selected)) !== 'db') await page.click('[data-pod="db"]');
    await page.click('[data-node="node-c"]');
  }
  check(/Out of chances/i.test(await page.locator('.veil').innerText()), 'expert: second refusal resets the level and lists the misses');
  check((await page.locator('.veil .miss').count()) === 2, 'the reset lists both misses');
  await continueDialog(page);
  check((await page.evaluate(() => window.__pending.play.refusalsUsed)) === 0, 'Try again starts the level fresh');
  // I know the basics: no coach on the first level, and the real YAML shows first.
  await page.evaluate(() => { localStorage.setItem('pending.difficulty', '"normal"'); window.__pending.start('1-1'); });
  check((await page.locator('.coach').count()) === 0, 'I know the basics: the first level has no coach');
  await page.evaluate(() => localStorage.setItem('pending.difficulty', '"easy"'));

  // Easy shows a plain-English line; expert does not.
  await page.evaluate(() => window.__pending.start('1-2'));
  check((await page.locator('.plainline').count()) === 1, 'easy: plain-English pod line shown');

  // Stuck: schedule with a pod that can't go anywhere shows the full Pending event.
  await page.evaluate(() => window.__pending.start('1-1')); await skipCoach(page);
  for (const [pod, node] of [['web-1', 'node-a'], ['web-2', 'node-b']]) {
    if ((await page.evaluate(() => window.__pending.view.selected)) !== pod) await page.click(`[data-pod="${pod}"]`);
    await page.click(`[data-node="${node}"]`);
  }
  // db (2 CPU) now fits nowhere but node-c has 1 CPU free: Schedule is allowed once nothing fits.
  const canSched = await page.locator('.actions .btn.primary').isEnabled();
  if (canSched) {
    await page.click('.actions .btn.primary');
    const t = await page.locator('.veil').innerText();
    check(/0\/3 nodes are available: 3 Insufficient cpu\./.test(t), 'stuck pod shows 0/3 nodes are available with the reasons');
    await continueDialog(page);
  } else check(false, 'Schedule enabled once nothing else fits');

  // Undo and take back.
  await page.evaluate(() => window.__pending.start('1-1')); await skipCoach(page);
  await pick(page, 'db');
  await page.click('[data-node="node-a"]');
  await page.keyboard.press('u');
  check((await page.evaluate(() => window.__pending.play.queue.length)) === 3, 'U undoes the last placement');
  if ((await page.evaluate(() => window.__pending.view.selected)) !== 'db') await page.click('[data-pod="db"]');
  await page.click('[data-node="node-a"]');
  await page.keyboard.press('Escape'); // put down the pod in hand, then a click on a placed pod sends it back
  await page.click('[data-chip="db"]');
  check((await page.evaluate(() => window.__pending.play.queue.length)) === 3, 'clicking a placed pod takes it back');

  // Hints cost a star.
  await page.evaluate(() => window.__pending.start('1-1')); await skipCoach(page);
  await page.click('.actions button:has-text("Hint")');
  check(/Hint:/.test(await page.locator('.status').innerText()), 'hint names a pod and a node');
  const stars = await solveWithClicks(page);
  check(stars === '1 of 3 stars' || stars === '2 of 3 stars', `a hint means fewer than 3 stars (${stars})`);
  await page.evaluate(() => document.querySelector('.veil')?.remove());

  // Why Pending? case: a wrong fix shows the new event; the right one schedules.
  await page.evaluate(() => window.__pending.start('1-6'));
  const fixes = page.locator('.fix');
  const n = await fixes.count();
  let sawWrong = false, sawRight = false;
  for (let i = 0; i < n && !sawRight; i++) {
    await fixes.nth(i).click();
    const out = await page.locator('.case [aria-live]').innerText();
    if (/Still Pending/.test(out)) { sawWrong = sawWrong || /nodes are available/.test(out); }
    if (/Successfully assigned|preempts/.test(out)) sawRight = true;
  }
  check(sawRight, 'case: the right fix schedules the pod');
  check(sawWrong || n === 1, 'case: a wrong fix shows the event that follows it');
  await page.waitForSelector('.veil .stars', { timeout: 5000 });
  check(true, 'case: win card shown');

  // World check: after the last level of world 1, 3 questions with the answers in shuffled places.
  await page.evaluate(() => {
    const s = {}; for (const id of ['1-1', '1-2', '1-3', '1-4', '1-5']) s[id] = 3;
    localStorage.setItem('pending.stars', JSON.stringify(s));
    window.__pending.start('1-6');
  });
  for (let i = 0; i < 6; i++) { const f = page.locator('.fix').nth(i); if (!(await f.count())) break; await f.click(); if (await page.locator('.veil .stars').count()) break; await page.waitForTimeout(50); }
  await page.waitForSelector('.veil .stars');
  await continueDialog(page);
  check((await page.evaluate(() => window.__pending.screen)) === 'check', 'world 1 done: the check opens');
  const positions = [];
  for (let q = 0; q < 3; q++) {
    const opts = page.locator('.opt');
    positions.push(await opts.count());
    await opts.first().click();
    check(/Right\.|Not quite\./.test(await page.locator('.card').innerText()), `check q${q + 1}: says right or not, with why`);
    await page.locator('.card .btn.primary').click();
  }
  check((await page.evaluate(() => window.__pending.screen)) === 'review', 'after the check: the review with You can now…');
  check(/You can now/.test(await page.locator('.card').innerText()), 'review lists what you can now do');
  check(/Go deeper/i.test(await page.locator('.card').innerText()), 'review points to the docs');

  await browser.close();
  done();
})();
