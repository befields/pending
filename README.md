<div align="center">

<img src="docs/screenshots/title.webp" alt="Title screen: the word Pending with blinking dots above glass node towers filling with pod blocks" width="800">

<h1>Pending</h1>

**A logic puzzle about where Kubernetes and OpenShift put your pods. Place every pod on a node so every rule holds, and learn to read why a pod is Pending. 37 levels, each proven to have exactly one answer.**

[![Licence: Apache-2.0](https://img.shields.io/badge/licence-Apache--2.0-blue)](LICENSE)
[![One HTML file](https://img.shields.io/badge/one-HTML%20file-c9190b)](#run-it-build-it-test-it)
[![Works offline](https://img.shields.io/badge/works-offline-2e7d32)](#run-it-build-it-test-it)
[![CI](https://github.com/befields/pending/actions/workflows/ci.yml/badge.svg)](https://github.com/befields/pending/actions/workflows/ci.yml)
[![CodeQL](https://github.com/befields/pending/actions/workflows/codeql.yml/badge.svg)](https://github.com/befields/pending/actions/workflows/codeql.yml)
[![Security](https://github.com/befields/pending/actions/workflows/security.yml/badge.svg)](https://github.com/befields/pending/actions/workflows/security.yml)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/befields/pending/badge)](https://scorecard.dev/viewer/?uri=github.com/befields/pending)

</div>

## What it is

*Pending* is a Sudoku-style logic puzzle built as one offline HTML file. You are the scheduler. Pods wait in a queue; you put each one on a node. A node refuses a pod that breaks a rule and shows the same `FailedScheduling` event a real cluster prints, so you learn the real wording while you play. After a wave is placed, things happen: a node drains, a zone fails, a DaemonSet rolls out, a high-priority pod arrives and someone gets evicted.

Every puzzle is proven by a solver that runs the same rules as the game: exactly one answer, and a trap (a common misreading, like "limits count") that would lead to a different answer, so you can't solve it by luck while holding the misconception. Design notes: [`docs/design.md`](docs/design.md). Every fact and its source: [`docs/facts.md`](docs/facts.md).

## 🎓 What you'll learn

| World | The idea you apply | How the puzzles enforce it |
| --- | --- | --- |
| 1 Fits | The scheduler counts **requests** against **allocatable**, not limits, not capacity. | Nodes have room by their limits or capacity but not by requests and allocatable (and the reverse). A pod with only a limit requests its limit. |
| 2 Labels | `nodeSelector` and node affinity: exact labels, In/NotIn/Exists, terms ORed, expressions ANDed, preferred never filters. | Labels that look the same but aren't; a preferred rule that tempts you onto a full node. |
| 3 Keep out | Taints and tolerations: key, value and effect must match; a toleration allows, it doesn't attract. Cordon and drain. | A tolerating pod that has to go *elsewhere*; a drain that sends pods looking for room. |
| 4 Apart | Pod anti-affinity, topologyKey, topology spread (maxSkew), pod affinity. | A three-zone spread puzzle; a zone fails and the app must keep running. |
| 5 Every node | DaemonSets: one pod per eligible node, only node-condition taints tolerated by default. | Leave room for an agent before it rolls out; a node joins mid-level. |
| 6 First in line | Priority and preemption: which node, which victims, `preemptionPolicy: Never`, and when Pending is fine. | You pick the node the scheduler preempts on and the pods it evicts. |
| Finale | Everything at once. | A drain, then a DaemonSet rollout, on one cluster. |

The last level of each world is a **Why Pending?** case: one stuck pod, its real event, the pod spec and `describe node`. Pick the one change that gets it running. After each world, a three-question check (questions you missed come first) and a "You can now…" review that points to the official docs.

## 🎮 How to play

Open `pending.html` by double-clicking it. It needs no network.

Click a pod, then click a node (or drag it there). When everything that can run is placed, press **Schedule**. Each refusal costs a chance; out of chances, the level resets. No refusals and no hints earns three stars.

| | Keyboard | Mouse / touch |
| --- | --- | --- |
| Place the selected pod | 1–9 (node number) | click or tap the node |
| Previous / next pod | `[` `]` | click or tap the pod |
| Take a pod back | U (undo) | double-click it on the node |
| Schedule | S | Schedule |
| Hint (costs stars) | H | Hint |
| Close, deselect | Esc | OK |
| Light / dark, motion | L, M | Options |

### Modes

- **Levels:** 37 levels over six worlds and a finale. Difficulty: **Easy** (5 chances, a plain-English line under each pod), **Normal** (3 chances), **Expert** (1 chance, YAML only).
- **Booth run:** four levels in a row (limits, tolerations, spread, one Why Pending? case), about five minutes, then a review.

Progress is saved in this browser only.

## 📸 Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/play.webp" alt="World 4, Spread evenly: the queue on the left, glass node towers over node cards in three zones, the pod's YAML in the inspector"></td>
    <td width="50%"><img src="docs/screenshots/refused.webp" alt="A refused drop: the FailedScheduling event, what the scheduler saw and why, with the deciding field highlighted in the YAML"></td>
  </tr>
  <tr>
    <td align="center">Placing pods</td>
    <td align="center">A refusal, with the real event</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/case.webp" alt="Why Pending? case: the FailedScheduling event, the pod YAML and four possible fixes"></td>
    <td width="50%"><img src="docs/screenshots/light.webp" alt="The light theme"></td>
  </tr>
  <tr>
    <td align="center">Why Pending?</td>
    <td align="center">Light theme</td>
  </tr>
</table>

## Two editions

Two editions come from the same code. `src/brand.ts` holds the switch; `npm run build:both` builds both.

| File | Edition | What's different |
| --- | --- | --- |
| `pending.html` | Red Hat edition | The official Red Hat logo on the title; OpenShift wording and `oc` commands. |
| `pending-open.html` | General edition (`vite build --mode open`) | No logo; Kubernetes wording and `kubectl` commands. |

The scheduler's messages are the same in both, because OpenShift runs the Kubernetes scheduler.

## Run it, build it, test it

To play, open `pending.html` (or `pending-open.html`) in a browser. To work on it:

```bash
npm ci
npm run dev          # Vite dev server
npm run validate     # solve every level -> docs/solver-report.md
npm run unit         # rule tests and learning bots
npm run build        # validate, unit tests, type-check, single-file build, CSP + URL + size check
npm run build:both   # both editions
npm test             # every browser test group (headless Chrome, software WebGL)
node tests/run-all.cjs learning   # one group
```

Node.js 22 or later. Set `CHROME_PATH` if Chrome is not at `/usr/bin/google-chrome`.

**What the tests check.** The rule tests compare every filter with the scheduler's real reason strings and message format. The learning bots play every level: the answer bot wins all 37 with three stars, while bots that hold a misconception (counting limits, trusting the biggest number, matching colours, trial and error) win only a few, and none wins a booth level. In the browser: every puzzle played to the end with real clicks, refusals showing the real event and the deciding field, the reset, the cases, the world check, the booth run, no network requests or CSP violations in either edition, no logo or OpenShift wording in the general edition, and phone, tablet, laptop and big-screen layouts.

CI runs everything on every pull request: the build (and a check that the committed HTML matches it), every browser test group, CodeQL, a dependency review, a secret scan and a check for tool attribution.

## Licence

Apache License 2.0. See [`LICENSE`](LICENSE) and [`NOTICE.md`](NOTICE.md) for the fonts, the logo and three.js.
