import 'fake-indexeddb/auto';
import { createIndexedDbSettings } from './local-settings';

let n = 0;
const fresh = () => createIndexedDbSettings(`settings-test-${++n}`);

describe('local settings in IndexedDB', () => {
  it('has nothing until something is saved', async () => {
    expect(await fresh().get('youtubeKey')).toBeUndefined();
  });

  it('gives back what was saved, and keeps each name apart', async () => {
    const s = fresh();
    await s.set('a', '1');
    await s.set('b', '2');
    expect(await s.get('a')).toBe('1');
    expect(await s.get('b')).toBe('2');
  });

  it('overwrites a value', async () => {
    const s = fresh();
    await s.set('a', '1');
    await s.set('a', '2');
    expect(await s.get('a')).toBe('2');
  });

  it('removes a value and does not mind removing one that is not there', async () => {
    const s = fresh();
    await s.set('a', '1');
    await s.remove('a');
    await s.remove('never-there');
    expect(await s.get('a')).toBeUndefined();
  });

  it('reads as empty, rather than throwing, when storage is unavailable', async () => {
    const original = globalThis.indexedDB;
    // @ts-expect-error simulating a browser with storage blocked
    globalThis.indexedDB = { open: () => { throw new Error('blocked'); } };
    try {
      const s = createIndexedDbSettings('blocked');
      expect(await s.get('a')).toBeUndefined();
      await expect(s.set('a', '1')).rejects.toThrow();
    } finally {
      globalThis.indexedDB = original;
    }
  });
});
