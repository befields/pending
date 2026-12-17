// Runs every test group as its own process, two at a time by default (PENDING_JOBS=n to change),
// so no single run takes more than a few minutes. Prints each group's time and result.
// Group names can be passed to run only some: node tests/run-all.cjs parity offline
const { spawn } = require('child_process');
const path = require('path');
const T = (f, ...a) => [path.join(__dirname, f), ...a];
const GROUPS = {
  'play-a': T('play-test.cjs', 'a'),
  'play-b': T('play-test.cjs', 'b'),
  learning: T('learning-test.cjs'),
  booth: T('booth-test.cjs'),
  offline: T('offline-test.cjs'),
  'sizes-a': T('sizes-test.cjs', 'a'),
  'sizes-b': T('sizes-test.cjs', 'b'),
};
const want = process.argv.slice(2); const names = want.length ? want : Object.keys(GROUPS);
for (const n of names) if (!GROUPS[n]) { console.error(`unknown group ${n}; groups: ${Object.keys(GROUPS).join(', ')}`); process.exit(2); }
const jobs = Math.max(1, +process.env.PENDING_JOBS || 2), queue = [...names], results = [];
const t0 = Date.now();
const run = () => new Promise((resolve) => {
  const next = () => {
    const n = queue.shift(); if (!n) return resolve();
    const start = Date.now(), log = [];
    const child = spawn(process.execPath, GROUPS[n], { stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', (d) => log.push(d)); child.stderr.on('data', (d) => log.push(d));
    child.on('close', (code) => {
      const secs = Math.round((Date.now() - start) / 1000), text = Buffer.concat(log).toString();
      results.push({ n, code, secs });
      console.log(`\n===== ${n}: ${code === 0 ? 'passed' : 'FAILED'} in ${secs} s =====`);
      if (code !== 0 || process.env.PENDING_VERBOSE) console.log(text); else console.log(text.trim().split('\n').slice(-2).join('\n'));
      next();
    });
  };
  next();
});
Promise.all(Array.from({ length: Math.min(jobs, names.length) }, run)).then(() => {
  console.log(`\n${results.map((r) => `${r.code === 0 ? 'ok  ' : 'FAIL'} ${r.n} (${r.secs} s)`).join('\n')}\ntotal ${Math.round((Date.now() - t0) / 1000)} s`);
  if (results.some((r) => r.code !== 0)) process.exitCode = 1;
});
