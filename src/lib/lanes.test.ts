import { describe, expect, it } from 'vitest';
import { BusyError, Lanes } from './lanes';

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Runs tasks that note when they start and end, so overlap shows. */
function watched(lanes: Lanes) {
  const active = new Map<string, number>();
  const most = { perKey: 0, all: 0 };
  const run = (key: string, ms = 2) =>
    lanes.run(key, async () => {
      active.set(key, (active.get(key) ?? 0) + 1);
      most.perKey = Math.max(most.perKey, active.get(key) ?? 0);
      most.all = Math.max(most.all, [...active.values()].reduce((sum, count) => sum + count, 0));
      await pause(ms);
      active.set(key, (active.get(key) ?? 0) - 1);
      return key;
    });
  return { run, most };
}

describe('Lanes', () => {
  it('runs one key’s tasks one at a time and different keys side by side, up to the width', async () => {
    const { run, most } = watched(new Lanes({ width: 3, depth: 50, waitMs: 1000 }));
    const keys = Array.from({ length: 40 }, (_, index) => `r${index % 5}`);
    expect(await Promise.all(keys.map((key) => run(key)))).toEqual(keys);
    expect(most).toEqual({ perKey: 1, all: 3 });
  });

  it('turns away what is past the depth at once, and takes more when the line has cleared', async () => {
    const { run } = watched(new Lanes({ width: 2, depth: 3, waitMs: 1000 }));
    const results = await Promise.allSettled([run('a'), run('a'), run('a'), run('a'), run('b')]);
    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'fulfilled', 'fulfilled', 'rejected', 'fulfilled']);
    expect((results[3] as PromiseRejectedResult).reason).toBeInstanceOf(BusyError);
    expect(await run('a')).toBe('a');
  });

  it('turns away a task that waited too long, without running it', async () => {
    const lanes = new Lanes({ width: 2, depth: 10, waitMs: 20 });
    let ran = false;
    const slow = lanes.run('a', () => pause(60));
    const late = lanes.run('a', async () => {
      ran = true;
    });
    await expect(late).rejects.toBeInstanceOf(BusyError);
    await slow;
    expect(ran).toBe(false);
  });

  it('goes on after a task fails', async () => {
    const lanes = new Lanes({ width: 1, depth: 10, waitMs: 1000 });
    const failed = lanes.run('a', async () => {
      throw new Error('no');
    });
    const next = lanes.run('a', async () => 'fine');
    await expect(failed).rejects.toThrow('no');
    expect(await next).toBe('fine');
  });
});
