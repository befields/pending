# Contributing to Pending

Thanks for helping. Small pull requests are easiest to review: one idea per pull request.

## Good ways to help

- New puzzles (the solver checks that each has exactly one answer and a working trap)
- New "Why Pending?" cases
- Clearer explanations in the field guide and the event cards

## Build and test

`npm ci && npm run build` proves every level with the solver, runs the rule and learning tests,
type-checks and builds `pending.html`; `npm test` runs the browser checks. See "Run it, build it,
test it" in the README.

## Adding a level

Levels live in `src/content/w1-3.ts` and `src/content/w4-6.ts`. Each puzzle needs:

- exactly one answer (`node tools/validate.ts <id>` prints what the solver found);
- a trap: a common misreading (from `src/content/traps.ts`) that must change the answer, so a
  player who holds the misconception can't solve it by luck;
- a goal line and an "aha" line in plain words.

`node tools/tune.ts <id>` searches node sizes when a level has more than one answer.

## Two editions

Run `npm run build:both` to rebuild both editions; `npm run build:open` makes only the general
edition. Both editions must keep working: the Red Hat edition shows the official logo and uses
OpenShift wording and `oc`; the general one shows no logo and uses Kubernetes wording and `kubectl`.

## House rules

- One offline file. No network calls, no tracking, no external scripts.
- Every fact is checked against the official documentation or the Kubernetes source and listed in
  `docs/facts.md`. Add the page you checked to the pull request.
- The scheduler's messages are the real ones, word for word. If upstream changes a message, change
  it in `src/game/model.ts` and in `docs/facts.md` together.
- Original levels, art and ideas only. Nothing taken from other games or other teaching material.
- Keyboard, touch, light and dark modes and reduced motion must keep working.
- Official logos and fonts are used unaltered.

## Licence

By sending a pull request you agree that your contribution is licensed under the Apache License 2.0,
the same as the rest of this repository (see `LICENSE`).
