// @vitest-environment node
import {
  CODE_ALPHABET,
  CODE_LENGTH,
  JOIN_KEY_ALPHABET,
  JOIN_KEY_LENGTH,
  isValidJoinKey,
  isValidRoomCode,
  joinPath,
  keyFromHash,
  makeJoinKey,
  makeRoomCode,
  normalizeRoomCode,
} from './roomCode';

// A tiny deterministic "random int" source for tests.
function seeded(seed: number) {
  return (max: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % max; // high bits: the low bits of this generator repeat quickly
  };
}

describe('room codes', () => {
  it('uses 20 letters with no vowels, so no accidental words', () => {
    expect(CODE_ALPHABET).toHaveLength(20);
    expect(new Set(CODE_ALPHABET).size).toBe(20);
    expect(CODE_ALPHABET).not.toMatch(/[AEIOU]/);
    expect(CODE_ALPHABET).toBe('BCDFGHJKLMNPQRSTVWXZ');
  });

  it('makes 4-letter codes from the alphabet', () => {
    const random = seeded(1);
    for (let i = 0; i < 200; i++) {
      const code = makeRoomCode(random);
      expect(code).toHaveLength(CODE_LENGTH);
      expect([...code].every((c) => CODE_ALPHABET.includes(c))).toBe(true);
    }
  });

  it('uses whatever the random source says, so tests are repeatable', () => {
    expect(makeRoomCode(() => 0)).toBe('BBBB');
    expect(makeRoomCode(() => 19)).toBe('ZZZZ');
    let n = 0;
    expect(makeRoomCode(() => n++)).toBe('BCDF');
  });

  it('asks the random source for numbers below the alphabet size', () => {
    const seen: number[] = [];
    makeRoomCode((max) => {
      seen.push(max);
      return 0;
    });
    expect(seen).toEqual([20, 20, 20, 20]);
  });

  it('validates codes', () => {
    expect(isValidRoomCode('KQMB')).toBe(true);
    expect(isValidRoomCode('KQ7M')).toBe(false);
    expect(isValidRoomCode('kqmb')).toBe(false);
    expect(isValidRoomCode('KQM')).toBe(false);
    expect(isValidRoomCode('KQMBB')).toBe(false);
    expect(isValidRoomCode('')).toBe(false);
  });

  it('normalizes what a guest types: trims, uppercases, drops spaces and dashes', () => {
    expect(normalizeRoomCode(' kq mb ')).toBe('KQMB');
    expect(normalizeRoomCode('k-q-m-b')).toBe('KQMB');
    expect(normalizeRoomCode('KQMB')).toBe('KQMB');
    expect(normalizeRoomCode('KQMA')).toBeNull(); // vowel
    expect(normalizeRoomCode('KQ')).toBeNull();
    expect(normalizeRoomCode('')).toBeNull();
  });
});

describe('join keys', () => {
  it('uses 32 characters without lookalikes (no 0 O 1 I)', () => {
    expect(JOIN_KEY_ALPHABET).toHaveLength(32);
    expect(new Set(JOIN_KEY_ALPHABET).size).toBe(32);
    expect(JOIN_KEY_ALPHABET).not.toMatch(/[01OI]/);
  });

  it('makes 8-character keys from the alphabet', () => {
    const random = seeded(7);
    for (let i = 0; i < 200; i++) {
      const key = makeJoinKey(random);
      expect(key).toHaveLength(JOIN_KEY_LENGTH);
      expect(isValidJoinKey(key)).toBe(true);
    }
  });

  it('is valid only when exactly 8 characters from the alphabet', () => {
    expect(isValidJoinKey('ABCDEFGH')).toBe(true);
    expect(isValidJoinKey('ABCDEFG')).toBe(false);
    expect(isValidJoinKey('ABCDEFGHJ')).toBe(false);
    expect(isValidJoinKey('abcdefgh')).toBe(false);
    expect(isValidJoinKey('ABCDEFG0')).toBe(false);
    expect(isValidJoinKey('')).toBe(false);
  });

  it('is not the same every time', () => {
    const random = seeded(3);
    expect(new Set(Array.from({ length: 50 }, () => makeJoinKey(random))).size).toBe(50);
  });
});

describe('join links', () => {
  it('puts the key in the URL fragment, which never reaches a server', () => {
    expect(joinPath('BCDF', 'ABCDEFGH')).toBe('r/BCDF#k=ABCDEFGH');
  });

  it('reads the key back from a fragment', () => {
    expect(keyFromHash('#k=ABCDEFGH')).toBe('ABCDEFGH');
    expect(keyFromHash('k=ABCDEFGH')).toBe('ABCDEFGH');
    expect(keyFromHash('#a=1&k=ABCDEFGH')).toBe('ABCDEFGH');
  });

  it('gives nothing for a missing or malformed key', () => {
    expect(keyFromHash('')).toBeNull();
    expect(keyFromHash('#')).toBeNull();
    expect(keyFromHash('#k=')).toBeNull();
    expect(keyFromHash('#k=short')).toBeNull();
    expect(keyFromHash('#k=abcdefgh')).toBeNull();
    expect(keyFromHash('#x=ABCDEFGH')).toBeNull();
  });
});
