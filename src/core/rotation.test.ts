// @vitest-environment node
import type { QueueItem } from './model';
import { insertIndex, insertItem } from './rotation';

let seq = 0;
const item = (singerUid: string, label = ''): QueueItem => ({
  id: `i${++seq}${label}`,
  songId: `song${seq}`,
  singerUid,
  addedAt: seq,
  source: 'library',
});
const q = (...singers: string[]) => singers.map((s) => item(s));
const singers = (queue: readonly QueueItem[]) => queue.map((i) => i.singerUid).join('');
const add = (queue: QueueItem[], singer: string, locked = 0) =>
  insertItem(queue, item(singer), 'round-robin', locked);

describe('first-come, first-served', () => {
  it('always appends', () => {
    const queue = q('A', 'B', 'A');
    expect(insertIndex(queue, 'C', 'fifo')).toBe(3);
    expect(insertIndex(queue, 'A', 'fifo')).toBe(3);
    expect(insertIndex([], 'A', 'fifo')).toBe(0);
  });
});

describe('round-robin placement', () => {
  it('puts the first song into an empty queue', () => {
    expect(insertIndex([], 'A', 'round-robin')).toBe(0);
  });

  it('lets one singer queue several songs in a row when nobody else is waiting', () => {
    let queue: QueueItem[] = [];
    for (let n = 0; n < 3; n++) queue = add(queue, 'A');
    expect(singers(queue)).toBe('AAA');
  });

  it('gives a newcomer a turn right after the first song of each waiting singer', () => {
    expect(singers(add(q('A', 'A', 'A'), 'B'))).toBe('ABAA');
    expect(singers(add(q('A', 'B', 'A'), 'C'))).toBe('ABCA');
    expect(singers(add(q('A', 'B', 'A', 'B'), 'C'))).toBe('ABCAB');
  });

  it('puts a second song after everyone queued has had a turn', () => {
    expect(singers(add(q('A', 'B', 'C'), 'A'))).toBe('ABCA');
    expect(singers(add(q('A', 'B', 'C', 'A'), 'B'))).toBe('ABCAB');
    expect(singers(add(q('A', 'B', 'A', 'B'), 'A'))).toBe('ABABA');
  });

  it('puts a repeat song ahead of a later singer only when that singer has not queued yet', () => {
    // C has two songs, A and B one each: A's second song waits for B's first turn, not C's second.
    expect(singers(add(q('A', 'B', 'C', 'C'), 'A'))).toBe('ABCAC');
  });

  it('is not affected by singers who only appear earlier in the queue', () => {
    expect(singers(add(q('B', 'A'), 'A'))).toBe('BAA');
  });

  it('does nothing to the existing order', () => {
    const queue = q('A', 'B', 'C', 'A');
    const ids = queue.map((i) => i.id);
    const next = add(queue, 'B');
    expect(next.filter((i) => ids.includes(i.id)).map((i) => i.id)).toEqual(ids);
    expect(next).toHaveLength(5);
  });

  it('does not mutate the input queue', () => {
    const queue = q('A', 'B');
    const copy = [...queue];
    add(queue, 'C');
    expect(queue).toEqual(copy);
  });
});

describe('the song playing now', () => {
  it('counts toward its singer, so their next song goes behind everyone waiting', () => {
    // A is playing (locked); B and C wait. A's new song goes after B and C.
    expect(singers(add(q('A', 'B', 'C'), 'A', 1))).toBe('ABCA');
  });

  it('keeps the playing song first and puts the next song right behind it when nobody waits', () => {
    expect(singers(add(q('A'), 'A', 1))).toBe('AA');
    expect(singers(add(q('A'), 'B', 1))).toBe('AB');
  });

  it('never inserts before the locked song', () => {
    const queue = q('A', 'B');
    for (const singer of ['A', 'B', 'C', 'D']) {
      expect(insertIndex(queue, singer, 'round-robin', 1)).toBeGreaterThanOrEqual(1);
      expect(insertIndex(queue, singer, 'fifo', 1)).toBeGreaterThanOrEqual(1);
    }
  });
});

// Fairness, checked over many random parties: add songs, play the next one, start songs.
// Removing a waiting song is left out on purpose: it never reorders the others, but it can
// open a gap (A B A B, then B's first song is removed: A A B). That is the remover's cost.
// Rule: between two songs by the same singer, every other singer still queued after the first
// has had a song.
function violation(queue: readonly QueueItem[]): string | null {
  for (let i = 0; i < queue.length; i++) {
    const s = queue[i]!.singerUid;
    const j = queue.findIndex((x, k) => k > i && x.singerUid === s);
    if (j === -1) continue;
    const waiting = new Set(queue.slice(i + 1).map((x) => x.singerUid));
    waiting.delete(s);
    const served = new Set(queue.slice(i + 1, j).map((x) => x.singerUid));
    for (const t of waiting) {
      if (!served.has(t)) return `${s} sings at ${i} and ${j} before ${t} has had a turn: ${singers(queue)}`;
    }
  }
  return null;
}

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('round-robin fairness (randomized)', () => {
  it.each(Array.from({ length: 200 }, (_, n) => n))('party %i', (seed) => {
    const random = rng(seed);
    const guests = ['A', 'B', 'C', 'D', 'E'].slice(0, 2 + Math.floor(random() * 4));
    let queue: QueueItem[] = [];
    let playing = false;

    for (let step = 0; step < 60; step++) {
      const roll = random();
      const locked = playing && queue.length > 0 ? 1 : 0;
      if (roll < 0.65) {
        const singer = guests[Math.floor(random() * guests.length)]!;
        const at = insertIndex(queue, singer, 'round-robin', locked);
        expect(at).toBeGreaterThanOrEqual(locked);
        expect(at).toBeLessThanOrEqual(queue.length);
        queue = insertItem(queue, item(singer), 'round-robin', locked);
      } else if (roll < 0.85) {
        queue = queue.slice(1); // the song ended or was skipped
        playing = false;
      } else {
        playing = queue.length > 0; // Stage starts the next song
      }
      expect(violation(queue)).toBeNull();
    }
  });
});
