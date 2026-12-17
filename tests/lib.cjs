// Shared helpers for the headless checks (Playwright + headless Chromium, software WebGL).
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright-core');

const ROOT = path.resolve(__dirname, '..');
const GAME = path.join(ROOT, process.env.PENDING_EDITION === 'open' ? 'pending-open.html' : 'pending.html');
const GAME_URL = `file://${GAME}`;
const SHOTS = path.join(ROOT, 'shots');

// Every uncaught error on any page of any context fails the group in done(), on top of the
// per-test checks, so a page a test opens without its own listener is covered too.
const pageErrors = [];
const watched = new WeakSet();
function watch(context) {
  if (!watched.has(context)) { watched.add(context); context.on('weberror', (e) => pageErrors.push(String(e.error()))); }
  return context;
}

// CHROME_PATH: use an installed Chrome (as in CI) instead of Playwright's downloaded Chromium.
async function launch() {
  if (!fs.existsSync(GAME)) throw new Error('pending.html missing: run npm run build first');
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH || undefined,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-gpu-vsync'],
  });
  const newContext = browser.newContext.bind(browser), newPage = browser.newPage.bind(browser);
  browser.newContext = async (o) => watch(await newContext(o));
  browser.newPage = async (o) => { const page = await newPage(o); watch(page.context()); return page; };
  return browser;
}

/** Wait until the game has drawn at least `n` frames. */
async function waitFrames(page, n = 4, timeout = 60000) {
  await page.waitForFunction((k) => window.__pending && window.__pending.frames() >= k, n, { timeout, polling: 100 });
}

let failures = 0;
function check(ok, msg) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!ok) failures++;
}
function done() {
  check(pageErrors.length === 0, `no uncaught errors on any page${pageErrors.length ? `: ${pageErrors.slice(0, 3).join(' | ')}` : ''}`);
  if (failures) { console.log(`${failures} check(s) failed`); process.exitCode = 1; } else console.log('all checks passed');
}

module.exports = { ROOT, GAME, GAME_URL, SHOTS, launch, waitFrames, check, done };

/** Opens the game fresh (empty localStorage) at a viewport. */
async function open(browser, viewport = { width: 1280, height: 800 }, edition) {
  const page = await browser.newPage({ viewport });
  await page.goto(edition === 'open' ? GAME_URL.replace('pending.html', 'pending-open.html') : GAME_URL);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => window.__pending && window.__pending.screen === 'title');
  return page;
}

/** Clicks the primary button of the open dialog. */
async function continueDialog(page) {
  await page.locator('.veil .btn.primary').first().click();
}

/**
 * Plays the current puzzle to the end with real clicks, using the engine's own answer for where
 * each pod goes. Returns the stars shown on the win card.
 */
async function solveWithClicks(page) {
  for (let guard = 0; guard < 200; guard++) {
    const st = await page.evaluate(() => {
      const p = window.__pending.play;
      if (!p) return { phase: 'none' };
      const veil = !!document.querySelector('.veil');
      const stars = document.querySelector('.veil .stars')?.getAttribute('aria-label') ?? null;
      const hint = p.phase === 'placing' && !veil ? p.hint() : null;
      const pp = p.pendingPreempt ? { node: p.pendingPreempt.node, victims: p.pendingPreempt.victims.map((v) => v.name) } : null;
      const v = window.__pending.view;
      const coach = v.coaching ? v.coach[v.coachAt] : null;
      return { phase: p.phase, veil, stars, hint, pp, coach, toast: !!document.querySelector('.toast'), sel: v.selected, busy: !!v.busy };
    });
    if (st.stars) return st.stars;
    if (st.phase === 'none') throw new Error('no puzzle running');
    if (st.veil) { await continueDialog(page); continue; }
    // Users' traffic or an incident is playing: the board takes no clicks until it ends.
    if (st.busy) { await page.waitForFunction(() => !window.__pending.view?.busy, null, { timeout: 15000, polling: 100 }); continue; }
    if (st.toast) { await page.keyboard.press('Escape'); continue; }
    if (st.phase === 'won') { await page.waitForSelector('.veil', { timeout: 15000 }); continue; }
    // The guided level: do what the coach asks.
    const c = st.coach;
    if (c && c.next) { await page.click('.coach .btn.primary'); continue; }
    if (c && c.expect === 'select') { await page.click(`[data-pod="${c.pod}"]`); continue; }
    if (c && (c.expect === 'refuse' || c.expect === 'place')) { await page.click(`[data-node="${c.node}"]`); continue; }
    if (st.phase === 'preemptNode') { await page.click(`[data-node="${st.pp.node}"]`); continue; }
    if (st.phase === 'preemptVictims') {
      for (const v of st.pp.victims) await page.click(`[data-chip="${v}"]`);
      await page.click('.actions .btn.primary');
      continue;
    }
    if (st.hint && !st.hint.undo) {
      await page.click(`[data-pod="${st.hint.pod}"]`).catch(() => {});
      const sel = await page.evaluate(() => window.__pending.view.selected);
      if (sel !== st.hint.pod) await page.click(`[data-pod="${st.hint.pod}"]`);
      await page.click(`[data-node="${st.hint.node}"]`);
      continue;
    }
    if (await page.locator('.actions .btn.primary').isDisabled()) throw new Error(`stuck with the main button off: ${JSON.stringify(st)}`);
    await page.click('.actions .btn.primary');
  }
  throw new Error('puzzle did not finish');
}

/** Turns off the coach of the guided level, for tests that use level 1-1 as a plain puzzle. */
async function skipCoach(page) {
  await page.evaluate(() => { const v = window.__pending.view; v.coach = []; v.selected = v.play.queue[0]?.name ?? null; v.render(); });
}

/** Picks up a waiting pod (clicking its tag) unless it is already in hand. */
async function pick(page, pod) {
  if ((await page.evaluate(() => window.__pending.view.selected)) !== pod) await page.click(`[data-pod="${pod}"]`);
}

module.exports.open = open;
module.exports.skipCoach = skipCoach;
module.exports.pick = pick;
module.exports.continueDialog = continueDialog;
module.exports.solveWithClicks = solveWithClicks;
