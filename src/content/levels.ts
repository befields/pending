import type { Level } from '../game/level.ts';
import { W1, W2, W3 } from './w1-3.ts';
import { W4, W5, W6, FINALE } from './w4-6.ts';

export const LEVELS: Level[] = [...W1, ...W2, ...W3, ...W4, ...W5, ...W6, ...FINALE];
/** Booth run: the limits trap, the toleration trap, the spread Sudoku, one case. */
export const BOOTH = ['1-2', '3-2', '4-3', '3-6'];
