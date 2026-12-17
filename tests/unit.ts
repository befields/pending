// The scheduling model against hand-checked cases and the scheduler's real strings (docs/facts.md).
import {
  R, NOT_HELPFUL, NO_VICTIMS, daemonPodFor, failedScheduling, filterNode, fitMessage, preemptionChoice, preemptionVictims, requests, tolerates,
} from '../src/game/model.ts';
import { N, P, DS, taint, tol, HOST, ZONE } from '../src/content/build.ts';
import { LEVELS } from '../src/content/levels.ts';
import { caseResults } from '../src/game/cases.ts';
import { explain } from '../src/game/explain.ts';
import { Play } from '../src/game/play.ts';
import { QUESTIONS, WORLDS, FIELD_GUIDE } from '../src/content/teach.ts';
import type { PuzzleLevel } from '../src/game/level.ts';
import { check, done } from './check.ts';

// Exact strings from kubernetes/kubernetes pkg/scheduler (checked 2026-12-16, see docs/facts.md).
check(R.cpu === 'Insufficient cpu' && R.memory === 'Insufficient memory' && R.pods === 'Too many pods', 'resource reasons');
check(R.taint === 'node(s) had untolerated taint(s)', 'taint reason (1.35+ wording)');
check(R.affinity === "node(s) didn't match Pod's node affinity/selector", 'node affinity reason');
check(R.anti === "node(s) didn't match pod anti-affinity rules" && R.podAffinity === "node(s) didn't match pod affinity rules" && R.existingAnti === "node(s) didn't satisfy existing pods anti-affinity rules", 'inter-pod reasons');
check(R.spread === "node(s) didn't match pod topology spread constraints", 'spread reason');
check(R.unschedulable === 'node(s) were unschedulable', 'unschedulable reason');
check(NOT_HELPFUL === 'Preemption is not helpful for scheduling' && NO_VICTIMS === 'No preemption victims found for incoming pod', 'preemption reasons');
check(fitMessage(3, [[R.taint], [R.cpu], [R.cpu]]) === '0/3 nodes are available: 1 node(s) had untolerated taint(s), 2 Insufficient cpu.', 'reasons counted and sorted as text');

// Requests and limits.
check(requests(P('a', 'a', 500, 256, { lim: [2000] })).cpu === 500, 'limits are not requests');
check(requests(P('b', 'b', 1500, 1024, { limitsOnly: true })).cpu === 1500, 'a limit with no request becomes the request');
const n1 = N('n1', 'z', 1000, 1024);
check(filterNode(P('x', 'x', 1000, 1024, { lim: [4000, 8192] }), n1, { nodes: [n1], placed: [] }).length === 0, 'fits exactly on allocatable, limits ignored');
check(filterNode(P('x', 'x', 1001, 1, {}), n1, { nodes: [n1], placed: [] })[0] === R.cpu, 'one millicore over allocatable is refused');
const both = filterNode(P('x', 'x', 2000, 2048), n1, { nodes: [n1], placed: [] });
check(both.includes(R.cpu) && both.includes(R.memory), 'both resources reported when both are short');

// Taints and tolerations.
const t = taint('gpu', 'true', 'NoSchedule');
check(tolerates([tol('gpu', 'true', 'NoSchedule')], t), 'exact toleration matches');
check(tolerates([tol('gpu', undefined)], t), 'Exists with no effect matches');
check(!tolerates([tol('gpu', 'true', 'NoExecute')], t), 'another effect does not match');
check(!tolerates([tol('gpu', 'false', 'NoSchedule')], t), 'another value does not match with Equal');
check(tolerates([{ operator: 'Exists' }], t), 'empty key with Exists matches every taint');
const soft = N('s', 'z', 1000, 1024, { taints: [taint('m', 'x', 'PreferNoSchedule')] });
check(filterNode(P('p', 'p', 100, 1), soft, { nodes: [soft], placed: [] }).length === 0, 'PreferNoSchedule never refuses');
const cordoned = N('c', 'z', 1000, 1024, { unschedulable: true });
check(filterNode(P('p', 'p', 100, 1), cordoned, { nodes: [cordoned], placed: [] })[0] === R.unschedulable, 'cordoned node refuses new pods');

// Selectors and affinity.
const lab = N('l', 'zone-a', 1000, 1024, { labels: { disktype: 'ssd' } });
check(filterNode(P('p', 'p', 1, 1, { sel: { 'disk-type': 'ssd' } }), lab, { nodes: [lab], placed: [] })[0] === R.affinity, 'a look-alike key does not match');
check(filterNode(P('p', 'p', 1, 1, { aff: [[{ key: 'gpu', operator: 'Exists' }], [{ key: 'disktype', operator: 'In', values: ['ssd'] }]] }), lab, { nodes: [lab], placed: [] }).length === 0, 'terms are ORed');
check(filterNode(P('p', 'p', 1, 1, { aff: [[{ key: 'gpu', operator: 'Exists' }, { key: 'disktype', operator: 'In', values: ['ssd'] }]] }), lab, { nodes: [lab], placed: [] })[0] === R.affinity, 'expressions are ANDed');
check(filterNode(P('p', 'p', 1, 1, { aff: [[{ key: 'tier', operator: 'NotIn', values: ['x'] }]] }), lab, { nodes: [lab], placed: [] }).length === 0, 'NotIn passes a node without the label');
check(filterNode(P('p', 'p', 1, 1, { pref: [{ weight: 50, expr: [{ key: 'gpu', operator: 'Exists' }] }] }), lab, { nodes: [lab], placed: [] }).length === 0, 'preferred affinity never filters');

// Anti-affinity, spread.
const a = N('a', 'zone-a', 4000, 8192), b = N('b', 'zone-a', 4000, 8192), cz = N('c', 'zone-b', 4000, 8192);
const w = (i: number) => P(`web-${i}`, 'web', 100, 1, { anti: [['web', HOST]], template: 'web' });
check(filterNode(w(2), a, { nodes: [a, b], placed: [{ pod: w(1), node: 'a' }] })[0] === R.existingAnti, 'existing pod anti-affinity is checked first');
const wz = (i: number) => P(`api-${i}`, 'api', 100, 1, { anti: [['api', ZONE]], template: 'api' });
check(filterNode(wz(2), b, { nodes: [a, b, cz], placed: [{ pod: wz(1), node: 'a' }] }).length > 0, 'zone anti-affinity blocks another node in the same zone');
const sp = (i: number) => P(`s-${i}`, 's', 100, 1, { spread: [1, ZONE], template: 's' });
check(filterNode(sp(2), b, { nodes: [a, b, cz], placed: [{ pod: sp(1), node: 'a' }] })[0] === R.spread, 'maxSkew 1: a second pod in zone-a waits for zone-b');
check(filterNode(sp(2), cz, { nodes: [a, b, cz], placed: [{ pod: sp(1), node: 'a' }] }).length === 0, 'zone-b is allowed');

// Preemption.
const pn = N('p1', 'z', 2000, 4096), pm = N('p2', 'z', 2000, 4096);
const run = [
  { pod: P('w', 'w', 1000, 1, { prio: ['prod', 1000] }), node: 'p1' }, { pod: P('b', 'b', 1000, 1, { prio: ['low', 0] }), node: 'p1' },
  { pod: P('x', 'x', 1000, 1, { prio: ['prod', 1000] }), node: 'p2' }, { pod: P('r', 'r', 1000, 1, { prio: ['r', 100] }), node: 'p2' },
];
const hi = P('pay', 'pay', 1000, 1, { prio: ['hi', 1000000] });
check(preemptionVictims(hi, pn, { nodes: [pn, pm], placed: run })?.map((v) => v.name).join() === 'b', 'only the lowest pod needed is evicted');
check(preemptionChoice(hi, { nodes: [pn, pm], placed: run }).map((x) => x.node).join() === 'p1', 'the node with the lowest-priority victims is chosen');
check(preemptionChoice({ ...hi, preemptionPolicy: 'Never' }, { nodes: [pn, pm], placed: run }).length === 0, 'Never does not preempt');
const eq = P('eq', 'eq', 1000, 1);
check(/No preemption victims found for incoming pod/.test(failedScheduling(eq, { nodes: [pn, pm], placed: run.map((r) => ({ ...r, pod: { ...r.pod, priority: 0 } })) })), 'equal priority finds no victims');
const tainted = N('t', 'z', 4000, 4096, { taints: [t] });
check(failedScheduling(P('q', 'q', 100, 1), { nodes: [tainted], placed: [] }) === '0/1 nodes are available: 1 node(s) had untolerated taint(s). preemption: 0/1 nodes are available: 1 Preemption is not helpful for scheduling.', 'full message for a taint, with the preemption part');

// DaemonSets.
const ds = DS('agent', 'agent', 100, 1);
check(daemonPodFor(ds, tainted) === null, 'a DaemonSet does not tolerate custom taints by itself');
check(daemonPodFor(DS('agent', 'agent', 100, 1, { tol: [tol('gpu', undefined)] }), tainted) !== null, 'with a toleration it covers the tainted node');
check(daemonPodFor(ds, cordoned) !== null, 'it tolerates unschedulable (cordoned) nodes automatically');
check(daemonPodFor(DS('g', 'g', 1, 1, { sel: { gpu: 'true' } }), lab) === null, 'its nodeSelector limits the nodes');

// Cases: exactly the right fix works.
for (const l of LEVELS) if (l.kind === 'case') {
  const r = caseResults(l);
  check(r.filter((x) => x.works).length === 1 && r[l.right].works, `${l.id}: only the right fix works`);
  check(r.every((x, i) => i === l.right || x.msg.startsWith('0/')), `${l.id}: every wrong fix shows a real event`);
}

// Explanations name the misreading the level is built around.
const l12 = LEVELS.find((l) => l.id === '1-5') as PuzzleLevel;
{
  const p = new Play(l12);
  p.tryPlace('cron', 'node-c');
  const batch = p.pod('batch')!, tight = p.node('node-c');
  const reasons = filterNode(batch, tight, p.cluster);
  check(reasons[0] === R.cpu, 'batch no longer fits node-c once cron is there');
  const why = explain(batch, tight, reasons, p.cluster);
  check(why.topic === 'limitsOnly', `limit-only refusal explains the copied request (${why.topic})`);
}
const l32 = LEVELS.find((l) => l.id === '3-2') as PuzzleLevel;
{
  const p = new Play(l32);
  const metrics = p.pod('metrics')!;
  const g = p.node('gpu-1');
  check(explain(metrics, g, filterNode(metrics, g, p.cluster), p.cluster).topic === 'effects', 'wrong-effect toleration is explained as an effect mismatch');
}

// Every topic a level, world or question uses has a field guide entry and at least one question.
const topics = new Set(WORLDS.flatMap((x) => x.topics));
for (const tp of topics) {
  check(!!FIELD_GUIDE[tp], `field guide has ${tp}`);
  check(QUESTIONS.some((q) => q.topic === tp), `a question covers ${tp}`);
}
for (const l of LEVELS) for (const tp of l.teaches ?? []) check(!!FIELD_GUIDE[tp], `${l.id} teaches ${tp}, which has a field guide entry`);
check(QUESTIONS.every((q) => q.options.length === 4 && new Set(q.options).size === 4), 'every question has four distinct options');
done();
