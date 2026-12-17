// The file is one offline page: no request leaves it, the CSP is in place, nothing is stored but
// progress, and the general edition carries no Red Hat logo or OpenShift wording.
const fs = require('fs');
const path = require('path');
const { launch, check, done, open, ROOT } = require('./lib.cjs');
(async () => {
  for (const ed of ['redhat', 'open']) {
    const file = path.join(ROOT, ed === 'open' ? 'pending-open.html' : 'pending.html');
    if (!fs.existsSync(file)) { check(false, `${path.basename(file)} built`); continue; }
    const html = fs.readFileSync(file, 'utf8');
    check(/http-equiv="Content-Security-Policy"/.test(html) && /connect-src 'none'/.test(html), `${ed}: CSP with connect-src 'none'`);
    check(!/<script[^>]+src=/.test(html) && !/<link[^>]+stylesheet/.test(html), `${ed}: no external scripts or styles`);
    const browser = await launch();
    const ctx = await browser.newContext();
    const requests = [];
    await ctx.route('**/*', (route) => { const u = route.request().url(); if (!u.startsWith('file:') && !u.startsWith('data:') && !u.startsWith('blob:')) { requests.push(u); return route.abort(); } return route.continue(); });
    const page = await ctx.newPage();
    const csp = [];
    page.on('console', (m) => { if (/Content Security Policy/.test(m.text())) csp.push(m.text()); });
    await page.goto(`file://${file}`);
    await page.waitForFunction(() => window.__pending && window.__pending.screen === 'title');
    await page.evaluate(() => window.__pending.start('4-3'));
    await page.waitForTimeout(400);
    await page.evaluate(() => window.__pending.start('3-6'));
    check(requests.length === 0, `${ed}: no network requests${requests.length ? ': ' + requests.slice(0, 3).join(' ') : ''}`);
    check(csp.length === 0, `${ed}: no CSP violations${csp.length ? ': ' + csp[0].slice(0, 120) : ''}`);
    const keys = await page.evaluate(() => Object.keys(localStorage));
    check(keys.every((k) => k.startsWith('pending.')), `${ed}: localStorage only holds pending.* keys`);
    await page.evaluate(() => window.__pending.intro('1-1'));
    const text = await page.evaluate(() => document.body.innerText);
    await page.evaluate(() => { document.querySelector('#ui').innerHTML = ''; });
    if (ed === 'open') {
      check(!/svg\+xml/.test(html), 'open: no SVG logo in the file');
      check(!/OpenShift|Red Hat/.test(html.replace(/Red Hat (Display|Text|Mono)/g, '')), 'open: no OpenShift or Red Hat wording in the file');
      check(/kubectl/.test(html), 'open: uses kubectl');
    } else {
      check(/OpenShift/.test(text) || /OpenShift/.test(html), 'redhat: OpenShift wording');
      check(/svg\+xml/.test(html), 'redhat: the official logo is inlined');
    }
    await browser.close();
  }
  done();
})();
