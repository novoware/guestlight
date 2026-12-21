// Room codes and join keys. Random numbers come in as a function, so core stays pure and
// tests are repeatable. Adapters pass a source backed by crypto.getRandomValues.

export type RandomInt = (maxExclusive: number) => number;

// 20 consonants: no vowels (so no accidental words) and nothing that looks like a digit.
export const CODE_ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ';
export const CODE_LENGTH = 4;

// 32 characters without lookalikes (no 0, O, 1, I): 8 of them is 40 bits, plenty for a party.
export const JOIN_KEY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const JOIN_KEY_LENGTH = 8;

function make(alphabet: string, length: number, randomInt: RandomInt): string {
  let out = '';
  for (let i = 0; i < length; i++) out += alphabet[randomInt(alphabet.length)];
  return out;
}

const isMadeOf = (text: string, alphabet: string, length: number) =>
  text.length === length && [...text].every((c) => alphabet.includes(c));

export const makeRoomCode = (randomInt: RandomInt): string => make(CODE_ALPHABET, CODE_LENGTH, randomInt);
export const makeJoinKey = (randomInt: RandomInt): string => make(JOIN_KEY_ALPHABET, JOIN_KEY_LENGTH, randomInt);

export const isValidRoomCode = (code: string): boolean => isMadeOf(code, CODE_ALPHABET, CODE_LENGTH);
export const isValidJoinKey = (key: string): boolean => isMadeOf(key, JOIN_KEY_ALPHABET, JOIN_KEY_LENGTH);

// What a guest typed ("kq mb", "k-q-m-b") as a code, or null if it can't be one.
export function normalizeRoomCode(input: string): string | null {
  const code = input.replace(/[\s-]+/g, '').toUpperCase();
  return isValidRoomCode(code) ? code : null;
}

// The path (below the site's base) a guest opens from the QR code.
export const joinPath = (code: string, key: string): string => `r/${code}#k=${key}`;

// The join key from a URL fragment such as "#k=ABCDEFGH", or null if there is none.
export function keyFromHash(hash: string): string | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const key = params.get('k');
  return key !== null && isValidJoinKey(key) ? key : null;
}
