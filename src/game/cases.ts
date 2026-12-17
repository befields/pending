import { type Cluster, failedScheduling, legalNodes, preemptionChoice } from './model.ts';
import type { CaseLevel } from './level.ts';

/** For each fix of a "Why Pending?" case: does the pod schedule (or preempt) afterwards, and if not, its new event message. */
export function caseResults(l: CaseLevel): { works: boolean; msg: string; preempts: boolean }[] {
  return l.fixes.map((f) => {
    const { nodes, pod } = f.apply(structuredClone(l.nodes), structuredClone(l.pending));
    const c: Cluster = { nodes, placed: l.running };
    const fits = legalNodes(pod, c).length > 0, preempts = !fits && preemptionChoice(pod, c).length > 0;
    return { works: fits || preempts, preempts, msg: fits || preempts ? '' : failedScheduling(pod, c) };
  });
}
