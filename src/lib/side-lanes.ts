import { Lanes } from './lanes';

/**
 * Turns on this server for what goes on beside orders and must never keep one waiting: stock and shifts. Two at once,
 * and each may read on a second connection: with the orders' six, that is all of the pool's ten at worst.
 */
export const sideLanes = new Lanes({ width: 2, depth: 100, waitMs: 6_000 });
