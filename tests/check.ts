let failures = 0, passes = 0;
export function check(ok: boolean, msg: string) {
  if (ok) passes++; else failures++;
  if (!ok || process.env.VERBOSE) console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`);
}
export function done() {
  console.log(failures ? `${failures} check(s) failed, ${passes} passed` : `all ${passes} checks passed`);
  if (failures) process.exitCode = 1;
}
