// Boot, screens and navigation. Game rules live in src/game; this file only shows them.
import './ui/style.css';
import { LEVELS, BOOTH } from './content/levels.ts';
import { BRIEFS, teamOf } from './content/briefs.ts';
import { BASICS, FIELD_GUIDE, GLOSSARY, GO_DEEPER, NEW_WORDS, QUESTIONS, TITLE_LEARN, WORLDS, type Question } from './content/teach.ts';
import type { CaseLevel, Level, PuzzleLevel } from './game/level.ts';
import type { Difficulty, Miss, Play } from './game/play.ts';
import { caseResults } from './game/cases.ts';
import { failedScheduling, type Cluster } from './game/model.ts';
import { describeNode, podYaml } from './game/yaml.ts';
import { cpu, mem } from './game/explain.ts';
import { CLI, OPEN_EDITION, PLATFORM } from './brand.ts';
import { Hall, appCss, type HallState } from './render/hall.ts';
import { store, run } from './store.ts';
import { sfx } from './audio/sfx.ts';
import { createLogo } from './ui/logo.ts';
import { $, clear, h, shuffle, yaml } from './ui/dom.ts';
import { PlayView, eventLine, missList, overlay, type DayStats } from './ui/playview.ts';

const ui = $('#ui')!;
const canvas = $<HTMLCanvasElement>('#stage')!;
const root = document.documentElement;
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
let hall: Hall | null = null;
try { hall = new Hall(canvas); } catch { canvas.style.display = 'none'; document.documentElement.classList.add('no3d'); }
// A stand-in when WebGL is unavailable: the labels then sit in plain rows and carry the whole game.
const nullHall = { setState() {}, select() {}, showGhost() {}, flash() {}, bounce() {}, dimZone() {}, resize() {}, setTheme() {}, setOverlay() {}, setInsets() {}, traffic: (_ms: number, _hit: () => void, done: () => void) => { done(); return false; }, stopTraffic() {}, alarm() {}, anchor: () => null, frames: 0, motion: false, sway: false, users: false, paused: true, onPick: null, onHover: null } as unknown as Hall;
const B = () => hall ?? nullHall;

type Screen = 'basics' | 'title' | 'map' | 'intro' | 'play' | 'case' | 'check' | 'review' | 'how' | 'options' | 'learned';
let screen: Screen = 'title';
let view: PlayView | null = null;
let booth: { ids: string[]; i: number } | null = null;
let modalOpen: { close: () => void } | null = null;

// ------------------------------------------------------------------ settings
function applyTheme() {
  root.classList.toggle('light', store.theme === 'light');
  B().setTheme(store.theme === 'dark');
}
function applyMotion() {
  const on = store.motion && !reduce.matches;
  root.classList.toggle('still', !on);
  B().motion = on;
}
applyTheme(); applyMotion();
reduce.addEventListener('change', applyMotion);

// ------------------------------------------------------------------ the 3D stage
function placeStage(on: boolean) {
  const b = B();
  if (!on || !hall) { canvas.style.display = 'none'; b.paused = true; return; }
  canvas.style.display = 'block'; b.paused = false;
  Object.assign(canvas.style, { left: '0', top: '0', width: '100vw', height: '100vh' });
  b.resize(innerWidth, innerHeight);
}
addEventListener('resize', () => { if (canvas.style.display === 'block') B().resize(innerWidth, innerHeight); });

// Demo clusters for the title and the intro: made-up pods hopping onto racks.
let demoTimer = 0;
const dbot = (name: string, app: string, cpu: number) => ({ name, app, cpu, mem: 256, daemon: false });
const DEMO_RACKS = [
  { name: 'node-1', zone: 'zone-a', cpu: 2000, cap: 2000, mem: 65536, tainted: false, cordoned: false },
  { name: 'node-2', zone: 'zone-a', cpu: 1500, cap: 1500, mem: 65536, tainted: false, cordoned: false },
  { name: 'node-3', zone: 'zone-b', cpu: 2000, cap: 2000, mem: 65536, tainted: true, cordoned: false },
  { name: 'node-4', zone: 'zone-b', cpu: 1000, cap: 1000, mem: 65536, tainted: false, cordoned: false },
];
function demoLoop() {
  clearTimeout(demoTimer);
  const pods = [dbot('web-1', 'web', 500), dbot('api', 'api', 1000), dbot('db', 'db', 750), dbot('web-2', 'web', 500), dbot('cache', 'cache', 500), dbot('queue', 'queue', 250), dbot('cron', 'cron', 500)];
  const state: HallState = { racks: DEMO_RACKS, placed: Object.fromEntries(DEMO_RACKS.map((r) => [r.name, []])), waiting: [...pods] };
  B().setState(structuredClone(state), false);
  const step = () => {
    const pod = state.waiting.shift();
    if (!pod) { demoTimer = window.setTimeout(demoLoop, 2600); return; }
    const free = DEMO_RACKS.filter((r) => !r.tainted && r.cpu - state.placed[r.name].reduce((a, b) => a + b.cpu, 0) >= pod.cpu);
    if (free.length) state.placed[free[(pod.name.length + state.waiting.length) % free.length].name].push(pod);
    B().setState(structuredClone(state));
    demoTimer = window.setTimeout(step, B().motion ? 1100 : 2500);
  };
  demoTimer = window.setTimeout(step, 1200);
}

// ------------------------------------------------------------------ helpers
const byId = (id: string) => LEVELS.find((l) => l.id === id)!;
const worldLevels = (n: number) => LEVELS.filter((l) => l.world === n);
const nextLevel = () => LEVELS.find((l) => !store.solved(l.id));
function go(s: Screen) {
  view?.destroy(); view = null;
  modalOpen?.close(); modalOpen = null;
  document.querySelectorAll('.veil, .toast').forEach((x) => x.remove());
  screen = s;
  clear(ui);
  ui.scrollTop = 0;
  clearTimeout(demoTimer);
  if (s !== 'title' && s !== 'play' && s !== 'basics') placeStage(false);
}
function page(...kids: (Node | string | null | false)[]) { const p = h('main', { class: 'page' }, ...kids); ui.append(p); return p; }
const back = (to: () => void, label = 'Back') => h('button', { class: 'btn', onclick: to }, label);
function show(...kids: (Node | string | null | false)[]) { modalOpen?.close(); const m = overlay(...kids); modalOpen = { close: () => { m.close(); modalOpen = null; } }; return modalOpen; }
/** Three ways in. New to this (the default) builds up from zero; the other two skip the teaching screens. */
const MODES: Record<Difficulty, { label: string; tip: string }> = {
  easy: { label: 'New to this', tip: 'Start from zero: the basics first, a guided first level, plain words on every pod, 5 chances per level' },
  normal: { label: 'I know the basics', tip: 'You know pods and nodes: no intro or coach, the real YAML and describe output first, 3 chances per level' },
  expert: { label: 'Expert', tip: 'Run clusters already: YAML only, no hints on the pods, 1 chance per level' },
};
const beginner = () => store.difficulty === 'easy';
function diffSeg() {
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'How much you know already' });
  for (const d of ['easy', 'normal', 'expert'] as Difficulty[]) {
    seg.append(h('button', { 'aria-pressed': store.difficulty === d ? 'true' : 'false', title: MODES[d].tip, onclick: () => { store.difficulty = d; seg.replaceWith(diffSeg()); } }, MODES[d].label));
  }
  return seg;
}

// ------------------------------------------------------------------ title
function title() {
  go('title');
  const logo = createLogo(store.theme === 'dark' ? 'reverse' : 'standard');
  page(
    logo,
    h('h1', {}, 'Pending', h('span', { class: 'dots', 'aria-hidden': 'true' }, '...')),
    h('p', { class: 'sub' }, `You are the ${PLATFORM} scheduler. Put every pod on a machine that has room for it.`),
    h('div', { class: 'card learn' }, h('div', { class: 'kicker' }, "What you'll learn"), h('ul', {}, ...TITLE_LEARN.map((l) => h('li', {}, l)))),
    h('div', { class: 'row', style: 'justify-content:center' },
      h('button', { class: 'btn primary big', onclick: () => { if (beginner() && !store.seenGuide('basics')) return basics(0); const n = nextLevel(); if (n && !store.solved('1-1')) intro(n); else map(); } }, store.solved('1-1') ? 'Continue' : 'Start here'),
      h('button', { class: 'btn big', onclick: () => startBooth() }, 'Booth run · 4 puzzles'),
    ),
    h('div', { class: 'mode-pick' }, h('span', { class: 'kicker' }, 'I am'), diffSeg()),
    h('div', { class: 'row', style: 'justify-content:center' },
      h('button', { class: 'btn', onclick: map }, 'Levels'), h('button', { class: 'btn', onclick: how }, 'How to play'),
      h('button', { class: 'btn', onclick: options }, 'Options'), h('button', { class: 'btn', onclick: learned }, 'What I learned')),
    h('p', { class: 'foot' }, 'Runs offline in this one file. Progress stays in this browser.'),
  ).classList.add('title');
  placeStage(true);
  B().setInsets(0, 0, 0);
  demoLoop();
}

// ------------------------------------------------------------------ the basics, for someone brand new
function basics(i: number) {
  go('basics');
  placeStage(true);
  const b = BASICS[i];
  const racks = DEMO_RACKS.slice(0, 3).map((r) => ({ ...r, tainted: false, zone: 'zone-a' }));
  const pods = [dbot('web', 'web', 1000), dbot('api', 'api', 1500), dbot('db', 'db', 2500)];
  const empty = Object.fromEntries(racks.map((r) => [r.name, [] as ReturnType<typeof dbot>[]]));
  const ov = h('div', { class: 'hall-overlay' });
  const tagsFor = (st: HallState) => {
    clear(ov);
    for (const r of st.racks) { const usedCpu = st.placed[r.name].reduce((a, x) => a + x.cpu, 0); ov.append(h('div', { class: 'rack-tag', 'data-anchor': `node:${r.name}` }, h('span', { class: 'nm' }, r.name), h('span', { class: 'free' }, h('b', {}, `${(r.cpu - usedCpu) / 1000} CPU`), ' free'))); }
    for (const pd of st.waiting) ov.append(h('div', { class: `bot-tag${b.show !== 'pods' && pd.name === 'db' ? ' pendingtag' : ''}`, 'data-anchor': `pod:${pd.name}`, 'data-align': 'top', style: `--c:${appCss(pd.app)}` }, h('b', {}, pd.name), h('span', {}, `${pd.cpu / 1000} CPU`), b.show !== 'pods' && pd.name === 'db' ? h('span', { class: 'badge' }, 'Pending: no node has 2.5 CPU free') : null));
    for (const list of Object.values(st.placed)) for (const pd of list) ov.append(h('div', { class: 'chip-tag', 'data-anchor': `chip:${pd.name}` }, pd.name));
  };
  let st: HallState;
  if (b.show === 'pods') st = { racks: [], placed: {}, waiting: pods };
  else if (b.show === 'nodes') st = { racks, placed: empty, waiting: [] };
  else st = { racks, placed: { ...empty, 'node-1': [pods[0]], 'node-2': [pods[1]] }, waiting: [pods[2]] };
  if (b.show === 'schedule') {
    B().setState({ racks, placed: empty, waiting: pods }, false);
    tagsFor({ racks, placed: empty, waiting: pods });
    demoTimer = window.setTimeout(() => { B().setState(st); tagsFor(st); }, 900);
  } else { B().setState(st, false); tagsFor(st); }
  B().setOverlay(ov);
  const last = i === BASICS.length - 1;
  const card = h('div', { class: 'card basics', role: 'dialog', 'aria-label': 'The basics' },
    h('div', { class: 'kicker' }, `The basics · ${i + 1} of ${BASICS.length}`),
    h('h2', {}, b.title), h('p', {}, b.body),
    h('div', { class: 'dots' }, ...BASICS.map((_, k) => h('span', { class: k === i ? 'on' : '' }))),
    h('div', { class: 'row' },
      i > 0 ? h('button', { class: 'btn ghost', onclick: () => basics(i - 1) }, 'Back') : h('button', { class: 'btn ghost', onclick: title }, 'Title'),
      h('span', { class: 'spacer' }),
      h('button', { class: 'btn ghost', onclick: glossary }, 'All terms'),
      h('button', { class: 'btn primary big', onclick: () => { if (last) { store.markGuide('basics'); intro(LEVELS[0]); } else basics(i + 1); } }, last ? 'Try the first level' : 'Next'),
    ));
  ui.append(h('div', { class: 'basics-wrap' }, ov, card));
  B().setInsets(16, 0, innerHeight - card.getBoundingClientRect().top + 16);
  (card.querySelector('.btn.primary') as HTMLElement).focus();
}

function glossary() {
  const list = h('dl', { class: 'glossary' }, ...GLOSSARY.flatMap(([t, d]) => [h('dt', {}, t), h('dd', {}, d)]));
  const m = show(h('div', { class: 'kicker' }, 'Terms'), h('h2', {}, 'Words you will meet'), list,
    h('div', { class: 'row' }, h('span', { class: 'spacer' }), h('button', { class: 'btn primary', onclick: () => m.close() }, 'Close')));
}

// ------------------------------------------------------------------ map
function map() {
  go('map');
  booth = null;
  const nx = nextLevel();
  const grid = h('div', { class: 'worlds' });
  for (const w of WORLDS) {
    const lv = worldLevels(w.n);
    const stars = lv.reduce((s, l) => s + store.stars(l.id), 0);
    grid.append(h('section', { class: 'world' },
      h('div', { class: 'kicker' }, w.n === 7 ? 'Finale' : `World ${w.n}`), h('h3', {}, w.name), h('div', { class: 'tag' }, w.tagline),
      h('div', { class: 'levels' }, ...lv.map((l) => h('button', {
        class: `lvl${l === nx ? ' next' : ''}${l.kind === 'case' ? ' case' : ''}`, onclick: () => intro(l), 'aria-label': `${l.id} ${l.title}${store.solved(l.id) ? `, ${store.stars(l.id)} stars` : ''}`,
      }, h('b', {}, l.id), h('span', { class: 'st' }, '★'.repeat(store.stars(l.id)) || '·')))),
      h('div', { class: 'dim', style: 'font-size:.8em' }, `${stars}/${lv.length * 3} stars`),
      store.checked(w.n) ? h('button', { class: 'btn small', onclick: () => review(w.n) }, 'Review') : null,
    ));
  }
  page(h('div', { class: 'row', style: 'width:100%;max-width:1100px' }, h('h2', { style: 'margin:0' }, 'Levels'), h('span', { class: 'spacer' }), diffSeg(), back(title, 'Title')), grid);
}

// ------------------------------------------------------------------ level card + field guide
function guideCard(topic: string) {
  const g = FIELD_GUIDE[topic];
  if (!g) return null;
  return h('div', {}, h('div', { class: 'kicker' }, `How it looks in YAML · ${g.title}`), h('div', { class: 'guide' }, ...g.items.map(([c, t]) => h('div', { class: 'gi' }, h('code', {}, c), h('span', {}, t)))));
}
function intro(l: Level) {
  go('intro');
  const newTopics = (l.teaches ?? []).filter((t) => FIELD_GUIDE[t]);
  const w = WORLDS.find((x) => x.n === l.world)!;
  const tl = l.kind === 'puzzle' ? h('div', { class: 'timeline' }, ...l.waves.flatMap((wv, i) => [h('span', {}, `wave ${i + 1}: ${wv.length} pod${wv.length === 1 ? '' : 's'}`), l.events[i] ? h('span', { class: 'ev' }, evText(l, i)) : null])) : null;
  const first = l.id === `${l.world}-1` || l.world === 7;
  page(h('div', { class: 'card' },
    h('div', { class: 'kicker' }, `${l.world === 7 ? 'Finale' : `World ${l.world} · ${w.name}`} · ${l.id}${booth ? ` · booth ${booth.i + 1}/${booth.ids.length}` : ''}`),
    h('h2', {}, l.title),
    l.kind === 'puzzle' ? h('div', { class: 'ticket' }, h('b', {}, `Ticket from the ${teamOf(l.world)} team`), h('span', {}, 'Get their apps running and keep them up while users arrive.')) : null,
    BRIEFS[l.id] ? h('div', { class: 'brief' },
      h('div', { class: 'kicker' }, 'The idea'), h('p', { class: 'idea' }, BRIEFS[l.id].idea),
      h('div', { class: 'kicker' }, 'Your mission'), h('p', { class: 'mission' }, BRIEFS[l.id].mission)) : h('p', {}, l.goal),
    l.kind === 'case' ? h('p', { class: 'dim' }, 'Why Pending? One pod is stuck. Read the event and the specs, then pick the one change that gets it running.') : tl,
    first && l.world < 7 ? h('div', {}, h('div', { class: 'kicker' }, 'In this world you learn to'), h('ul', {}, ...w.learn.map((x) => h('li', {}, x)))) : null,
    first && beginner() && NEW_WORDS[l.world] ? h('div', {}, h('div', { class: 'kicker' }, 'New words'), h('dl', { class: 'glossary compact' }, ...NEW_WORDS[l.world].flatMap((t) => { const d = GLOSSARY.find(([k]) => k === t); return d ? [h('dt', {}, d[0]), h('dd', {}, d[1])] : []; }))) : null,
    ...(l.kind === 'puzzle' && l.guided ? [] : newTopics.map(guideCard)),
    h('div', { class: 'row' }, back(booth ? title : map, booth ? 'Quit' : 'Levels'), h('span', { class: 'spacer' }),
      h('button', { class: 'btn primary big', onclick: () => { newTopics.forEach((t) => store.markGuide(t)); start(l); } }, 'Start')),
  ));
}
function evText(l: PuzzleLevel, i: number) {
  const e = l.events[i]!;
  return e.kind === 'drain' ? `then ${e.node} drains` : e.kind === 'zoneDown' ? `then ${e.zone} fails` : e.kind === 'daemonSet' ? `then DaemonSet ${e.ds.name} rolls out` : e.kind === 'nodeJoin' ? `then ${e.node.name} joins` : `then ${e.pod.name} arrives`;
}

// ------------------------------------------------------------------ play
function start(l: Level) {
  if (l.kind === 'case') return caseView(l);
  go('play');
  if (!run.levels.includes(l.id)) run.levels.push(l.id);
  view = new PlayView({
    hall: B(), placeStage, glossary, quit: () => (booth ? title() : map()),
    won: (p, day) => won(l, p, undefined, undefined, day), failed: (p) => failed(l, p),
  }, l, store.difficulty, ui);
}

function won(l: Level, p: Play | null, stars = p?.stars() ?? 1, misses: Miss[] = p?.misses ?? [], day?: DayStats) {
  store.setStars(l.id, stars);
  run.misses.push(...misses);
  for (const t of l.teaches ?? []) store.addLearned(t, l.aha);
  if (!l.teaches?.length) store.addLearned(`level ${l.id}`, l.aha);
  const after = () => {
    if (booth) { booth.i++; if (booth.i < booth.ids.length) intro(byId(booth.ids[booth.i])); else boothReview(); return; }
    const lv = worldLevels(l.world);
    if (l.world < 7 && lv.every((x) => store.solved(x.id)) && !store.checked(l.world)) return check(l.world);
    const i = LEVELS.indexOf(l);
    const nx = LEVELS.slice(i + 1).find((x) => !store.solved(x.id)) ?? LEVELS[i + 1];
    if (l.world === 7) return finaleReview();
    if (nx) intro(nx); else map();
  };
  show(h('div', { class: 'kicker' }, `${l.id} solved`), h('div', { class: 'stars', 'aria-label': `${stars} of 3 stars` }, '★'.repeat(stars) + '☆'.repeat(3 - stars)),
    h('h2', {}, l.title),
    day ? h('div', { class: 'daystats' }, h('div', {}, h('b', {}, day.served.toLocaleString('en-US')), h('span', {}, 'users served')), h('div', {}, h('b', {}, `${day.uptime}%`), h('span', {}, 'uptime')), h('div', {}, h('b', {}, `${teamOf(l.world)}`), h('span', {}, 'team happy'))) : null,
    h('p', {}, l.aha),
    misses.length ? h('details', {}, h('summary', {}, `Refused ${misses.length} time${misses.length === 1 ? '' : 's'}`), ...missList(misses)) : null,
    h('div', { class: 'row' }, booth ? null : h('button', { class: 'btn', onclick: map }, 'Levels'), h('button', { class: 'btn', onclick: () => intro(l) }, 'Replay'), h('span', { class: 'spacer' }),
      h('button', { class: 'btn primary', onclick: after }, 'Next')));
}

function failed(l: Level, p: Play) {
  run.misses.push(...p.misses);
  show(h('div', { class: 'kicker' }, 'Out of chances'), h('h2', {}, 'The level resets'),
    h('p', {}, 'Here is what the scheduler saw each time:'), ...missList(p.misses),
    h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => (booth ? title() : map()) }, booth ? 'Quit' : 'Levels'), h('span', { class: 'spacer' }),
      h('button', { class: 'btn primary', onclick: () => start(l) }, 'Try again')));
}

// ------------------------------------------------------------------ Why Pending? cases
function caseView(l: CaseLevel) {
  go('case');
  const results = caseResults(l);
  const order = shuffle(l.fixes.map((_, i) => i), l.id.length / 10 + 0.13);
  const c: Cluster = { nodes: l.nodes, placed: l.running };
  const tried = new Set<number>();
  const misses: Miss[] = [];
  const out = h('div', { 'aria-live': 'polite' });
  const fixes = h('div', { class: 'opts' });
  const pick = (i: number, btn: HTMLElement) => {
    if (tried.has(i)) return;
    tried.add(i); btn.classList.add('tried');
    clear(out);
    const r = results[i], f = l.fixes[i];
    if (i === l.right) {
      sfx.win(); btn.classList.add('right');
      out.append(eventLine('Normal', r.preempts ? 'Preempted' : 'Scheduled', `pod/${l.pending.name}`, r.preempts ? `${l.pending.name} preempts lower-priority pods and schedules.` : `Successfully assigned default/${l.pending.name}`), h('p', { class: 'why' }, h('b', {}, 'Why: '), f.why));
      const stars = Math.max(1, 3 - (tried.size - 1));
      setTimeout(() => won(l, null, stars, misses), 900);
    } else {
      sfx.refuse(); btn.classList.add('wrong');
      misses.push({ level: l.id, pod: l.pending.name, node: '', message: f.label, saw: r.works ? 'It would run, but not for the reason in the event.' : r.msg, why: f.why, topic: l.teaches?.[0] ?? 'events', kind: 'refused' });
      out.append(h('p', {}, h('b', {}, 'Still Pending. '), 'The event after this change:'), eventLine('Warning', 'FailedScheduling', `pod/${l.pending.name}`, r.msg || '(it would schedule, but this is not the change the event asks for)'), h('p', { class: 'why' }, h('b', {}, 'Why: '), f.why));
    }
  };
  for (const i of order) {
    const f = l.fixes[i];
    const b: HTMLElement = h('button', { class: 'fix', onclick: () => pick(i, b) }, h('b', {}, f.label), h('pre', {}, f.diff));
    fixes.append(b);
  }
  const nodeCards = h('div', { class: 'case-nodes' }, ...l.nodes.map((n) => {
    const pods = l.running.filter((r) => r.node === n.name).map((r) => r.pod);
    return h('div', {}, yaml(describeNode(n) + '\nNon-terminated Pods:\n' + (pods.map((p) => `  ${p.name.padEnd(16)} ${cpu(p.resources.requests?.cpu ?? p.resources.limits?.cpu ?? 0).padStart(5)} ${mem(p.resources.requests?.memory ?? p.resources.limits?.memory ?? 0).padStart(6)}${p.priority !== undefined ? '  prio ' + p.priority : ''}`).join('\n') || '  (none)')));
  }));
  page(h('div', { class: 'row', style: 'width:100%;max-width:1150px' }, h('div', {}, h('div', { class: 'kicker' }, `${l.id} · Why Pending?`), h('h2', { style: 'margin:0' }, l.title)), h('span', { class: 'spacer' }), back(() => (booth ? title() : map()), booth ? 'Quit' : 'Levels')),
    h('div', { class: 'case' },
      h('div', { class: 'card full' }, h('p', { style: 'margin-top:0' }, l.goal), h('div', { class: 'cmd' }, `$ ${CLI} describe pod ${l.pending.name}   # Events`), eventLine('Warning', 'FailedScheduling', `pod/${l.pending.name}`, failedScheduling(l.pending, c))),
      h('div', { class: 'card' }, h('div', { class: 'kicker' }, `pod/${l.pending.name}`), yaml(podYaml(l.pending))),
      h('div', { class: 'card' }, h('div', { class: 'kicker' }, 'Pick the one change that gets it running'), fixes, out),
      h('div', { class: 'card full' }, h('div', { class: 'cmd' }, `$ ${CLI} describe nodes`), nodeCards),
    ));
}

// ------------------------------------------------------------------ world check
function check(n: number) {
  go('check');
  const w = WORLDS.find((x) => x.n === n)!;
  const missed = new Set(run.misses.filter((m) => w.topics.includes(m.topic)).map((m) => m.topic));
  const pool = shuffle(QUESTIONS.filter((q) => w.topics.includes(q.topic)));
  pool.sort((a, b) => Number(missed.has(b.topic)) - Number(missed.has(a.topic)));
  const qs = pool.slice(0, 3);
  let i = 0, right = 0;
  const card = h('div', { class: 'card' });
  page(card);
  const ask = (q: Question) => {
    clear(card);
    const opts = shuffle(q.options.map((o, k) => ({ o, k })));
    const box = h('div', { class: 'opts' });
    const after = h('div', { 'aria-live': 'polite' });
    for (const { o, k } of opts) {
      const b: HTMLButtonElement = h('button', { class: 'opt', onclick: () => {
        box.querySelectorAll('button').forEach((x) => ((x as HTMLButtonElement).disabled = true));
        const ok = k === q.right;
        if (ok) { right++; sfx.place(); } else sfx.refuse();
        b.classList.add(ok ? 'right' : 'wrong');
        box.querySelectorAll('button')[opts.findIndex((x) => x.k === q.right)].classList.add('right');
        after.append(h('p', {}, h('b', {}, ok ? 'Right. ' : 'Not quite. '), q.why),
          h('div', { class: 'row' }, h('span', { class: 'spacer' }), h('button', { class: 'btn primary', onclick: () => { i++; if (i < qs.length) ask(qs[i]); else { store.markChecked(n); review(n, right, qs.length); } } }, i + 1 < qs.length ? 'Next question' : 'See what you learned')));
        (after.querySelector('.btn.primary') as HTMLElement).focus();
      } }, o);
      box.append(b);
    }
    card.append(h('div', { class: 'kicker' }, `World ${n} check · ${i + 1}/${qs.length}`), h('h2', {}, q.q), q.code ? h('pre', { class: 'yaml' }, q.code) : '', box, after);
    (box.querySelector('button') as HTMLElement).focus();
  };
  ask(qs[0]);
}

// ------------------------------------------------------------------ reviews
function deeper() { return h('div', {}, h('div', { class: 'kicker' }, 'Go deeper'), h('ul', {}, ...GO_DEEPER.map((g) => h('li', {}, g)))); }
function review(n: number, right?: number, total?: number) {
  go('review');
  const w = WORLDS.find((x) => x.n === n)!;
  const misses = run.misses.filter((m) => worldLevels(n).some((l) => l.id === m.level));
  const nx = LEVELS.find((l) => l.world > n && !store.solved(l.id)) ?? LEVELS.find((l) => l.world === n + 1);
  page(h('div', { class: 'card' },
    h('div', { class: 'kicker' }, `World ${n} · ${w.name} · done`),
    right !== undefined ? h('p', {}, `Check: ${right}/${total} right.`) : null,
    h('ul', {}, ...w.canNow.map((c) => h('li', {}, c))),
    misses.length ? h('details', {}, h('summary', {}, `What tripped you up (${misses.length})`), ...missList(misses)) : null,
    deeper(),
    h('div', { class: 'row' }, back(map, 'Levels'), h('span', { class: 'spacer' }), nx ? h('button', { class: 'btn primary', onclick: () => intro(nx) }, `Next: ${nx.id} ${nx.title}`) : null),
  ));
}
function finaleReview() {
  go('review');
  page(h('div', { class: 'card' }, h('div', { class: 'kicker' }, 'Cluster complete'), h('h2', {}, 'You are the scheduler now'),
    h('ul', {}, ...WORLDS.flatMap((w) => w.canNow.slice(0, 1)).map((c) => h('li', {}, c))),
    run.misses.length ? h('details', {}, h('summary', {}, `Your misses this run (${run.misses.length})`), ...missList(run.misses)) : null,
    deeper(), h('p', { class: 'dim' }, 'Ready for more? Switch to I know the basics or Expert on the title screen and play again with the real YAML only.'),
    h('div', { class: 'row' }, back(title, 'Title'), h('span', { class: 'spacer' }), h('button', { class: 'btn primary', onclick: map }, 'Levels'))));
}
function startBooth() { run.clear(); booth = { ids: [...BOOTH], i: 0 }; intro(byId(BOOTH[0])); }
function boothReview() {
  const ids = booth!.ids; booth = null;
  go('review');
  const worlds = [...new Set(ids.map((id) => byId(id).world))];
  page(h('div', { class: 'card' }, h('div', { class: 'kicker' }, 'Booth run complete'), h('h2', {}, `${ids.reduce((s, id) => s + store.stars(id), 0)} stars`),
    h('ul', {}, ...ids.map((id) => h('li', {}, byId(id).aha))),
    h('div', { class: 'kicker' }, 'You can now'), h('ul', {}, ...worlds.map((n) => WORLDS.find((w) => w.n === n)!.canNow[0]).map((c) => h('li', {}, c))),
    run.misses.length ? h('details', {}, h('summary', {}, `What tripped you up (${run.misses.length})`), ...missList(run.misses)) : null,
    deeper(),
    h('div', { class: 'row' }, back(title, 'Title'), h('span', { class: 'spacer' }), h('button', { class: 'btn primary', onclick: () => intro(LEVELS[0]) }, 'Play all 37 from the start'))));
}

// ------------------------------------------------------------------ how to play, options, learned
function how() {
  go('how');
  page(h('div', { class: 'card' }, h('h2', {}, 'How to play'),
    h('p', {}, `You are the ${PLATFORM} scheduler. Pods wait in the queue; put each one on a node that will take it. A node refuses a pod that breaks a rule, and shows the same event a real cluster would.`),
    h('ul', {}, h('li', {}, 'Click a pod, then click a node (or drag it there).'), h('li', {}, 'Double-click a pod you placed this wave to take it back.'),
      h('li', {}, 'When every pod that can run is placed, press Schedule. Events then happen: a drain, a zone failing, a DaemonSet rolling out, a priority pod arriving.'),
      h('li', {}, 'Each refusal costs a chance. Out of chances, the level resets. No refusals and no hints: three stars.'),
      h('li', {}, 'Why Pending? levels give you one stuck pod and its event: pick the one change that fixes it.')),
    h('div', { class: 'kicker' }, 'Keys'),
    h('dl', { class: 'keys' }, ...([['1–9', 'place the selected pod on that node'], ['[ ]', 'previous / next pod'], ['S', 'Schedule'], ['U', 'undo'], ['H', 'hint'], ['Esc', 'close or deselect'], ['L', 'light / dark'], ['M', 'motion on / off']] as const).flatMap(([k, d]) => [h('dt', {}, h('kbd', {}, k)), h('dd', {}, d)])),
    h('div', { class: 'row' }, back(title)),
  ));
}
function options() {
  go('options');
  const toggle = (label: string, get: () => boolean, set: (v: boolean) => void) => {
    const b: HTMLButtonElement = h('button', { class: 'btn', 'aria-pressed': get() ? 'true' : 'false', onclick: () => { set(!get()); b.setAttribute('aria-pressed', get() ? 'true' : 'false'); b.textContent = `${label}: ${get() ? 'on' : 'off'}`; } }, `${label}: ${get() ? 'on' : 'off'}`);
    return b;
  };
  page(h('div', { class: 'card' }, h('h2', {}, 'Options'),
    h('div', { class: 'opts' },
      h('div', { class: 'row' }, 'I am', diffSeg()),
      toggle('Dark theme', () => store.theme === 'dark', (v) => { store.theme = v ? 'dark' : 'light'; applyTheme(); }),
      toggle('Motion', () => store.motion, (v) => { store.motion = v; applyMotion(); }),
      toggle('Sound', () => store.sound, (v) => { store.sound = v; }),
      h('button', { class: 'btn', onclick: () => { const m = show(h('h2', {}, 'Reset all progress?'), h('p', {}, 'Stars, checks and the learned log in this browser are cleared.'), h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => m.close() }, 'Cancel'), h('span', { class: 'spacer' }), h('button', { class: 'btn primary', onclick: () => { store.reset(); run.clear(); m.close(); applyTheme(); applyMotion(); title(); } }, 'Reset'))); } }, 'Reset progress'),
    ),
    h('p', { class: 'dim' }, OPEN_EDITION ? 'General edition.' : 'Red Hat edition.', ' Everything runs in this file; nothing is sent anywhere.'),
    h('div', { class: 'row' }, back(title)),
  ));
}
function learned() {
  go('learned');
  const l = store.learned();
  page(h('div', { class: 'card' }, h('h2', {}, 'What I learned'),
    l.length ? h('ul', {}, ...l.map((x) => h('li', {}, x.line))) : h('p', { class: 'dim' }, 'Solve a level and its idea lands here.'),
    h('div', { class: 'row' }, back(title)),
  ));
}

// ------------------------------------------------------------------ keys
addEventListener('keydown', (e) => {
  const t = e.target as HTMLElement;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
  if (e.key === 'l' || e.key === 'L') { store.theme = store.theme === 'dark' ? 'light' : 'dark'; applyTheme(); if (screen === 'title') title(); else if (screen === 'basics') basics(0); return; }
  if (e.key === 'm' || e.key === 'M') { store.motion = !store.motion; applyMotion(); return; }
  if (view && !document.querySelector('.veil') && view.key(e)) { e.preventDefault(); return; }
  if (e.key === 'Escape') {
    const veil = document.querySelector('.veil');
    if (veil && modalOpen) { modalOpen.close(); return; }
    if (!veil && screen !== 'title' && screen !== 'play') title();
  }
});

// ------------------------------------------------------------------ test hook (read-mostly; used by the browser tests)
declare global { interface Window { __pending: unknown } }
window.__pending = {
  get screen() { return screen; },
  get play() { return view?.play ?? null; },
  get view() { return view; },
  frames: () => hall?.frames ?? 0,
  webgl: () => !!hall,
  basics: () => basics(0),
  start: (id: string) => { booth = null; start(byId(id)); },
  intro: (id: string) => intro(byId(id)),
  booth: startBooth,
  ids: LEVELS.map((l) => l.id),
};

title();
