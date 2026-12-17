// Progress and settings in localStorage (prefix "pending."). Nothing leaves the browser.
import type { Difficulty, Miss } from './game/play.ts';

const K = 'pending.';
function get<T>(k: string, d: T): T { try { const v = localStorage.getItem(K + k); return v === null ? d : (JSON.parse(v) as T); } catch { return d; } }
function set(k: string, v: unknown) { try { localStorage.setItem(K + k, JSON.stringify(v)); } catch { /* private mode */ } }

export const store = {
  stars: (id: string) => get<Record<string, number>>('stars', {})[id] ?? 0,
  setStars(id: string, n: number) { const s = get<Record<string, number>>('stars', {}); if (n > (s[id] ?? 0)) { s[id] = n; set('stars', s); } },
  solved: (id: string) => (get<Record<string, number>>('stars', {})[id] ?? 0) > 0,
  allStars: () => get<Record<string, number>>('stars', {}),
  get difficulty(): Difficulty { return get<Difficulty>('difficulty', 'easy'); },
  set difficulty(d: Difficulty) { set('difficulty', d); },
  get theme(): 'dark' | 'light' { return get<'dark' | 'light'>('theme', 'dark'); },
  set theme(t: 'dark' | 'light') { set('theme', t); },
  get motion(): boolean { return get<boolean>('motion', true); },
  set motion(m: boolean) { set('motion', m); },
  get sound(): boolean { return get<boolean>('sound', true); },
  set sound(s: boolean) { set('sound', s); },
  seenGuide: (t: string) => get<string[]>('guide', []).includes(t),
  markGuide(t: string) { const g = get<string[]>('guide', []); if (!g.includes(t)) { g.push(t); set('guide', g); } },
  learned: () => get<{ topic: string; line: string }[]>('learned', []),
  addLearned(topic: string, line: string) { const l = get<{ topic: string; line: string }[]>('learned', []); if (!l.some((x) => x.line === line)) { l.push({ topic, line }); set('learned', l); } },
  checked: (world: number) => get<number[]>('checks', []).includes(world),
  markChecked(world: number) { const c = get<number[]>('checks', []); if (!c.includes(world)) { c.push(world); set('checks', c); } },
  reset() { for (const k of Object.keys(localStorage)) if (k.startsWith(K)) localStorage.removeItem(k); },
};

/** The run: what was missed since the player started, for comebacks and the review. */
export const run = {
  misses: [] as Miss[],
  levels: [] as string[],
  correct: [] as string[],
  clear() { this.misses = []; this.levels = []; this.correct = []; },
};
