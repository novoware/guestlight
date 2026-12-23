// Countries for the Browse screens. Each has a flag, drawn from its two-letter code. Taiwan,
// Hong Kong and Macau are listed apart from China on purpose.

const CODES: Readonly<Record<string, string>> = {
  'United States': 'US',
  'United Kingdom': 'GB',
  Canada: 'CA',
  Australia: 'AU',
  Ireland: 'IE',
  Sweden: 'SE',
  Norway: 'NO',
  Denmark: 'DK',
  Germany: 'DE',
  France: 'FR',
  Italy: 'IT',
  Spain: 'ES',
  Brazil: 'BR',
  Mexico: 'MX',
  'Puerto Rico': 'PR',
  Jamaica: 'JM',
  Barbados: 'BB',
  Japan: 'JP',
  'South Korea': 'KR',
  China: 'CN',
  Taiwan: 'TW',
  'Hong Kong': 'HK',
  Macau: 'MO',
  Singapore: 'SG',
  Malaysia: 'MY',
  Thailand: 'TH',
  Philippines: 'PH',
  Indonesia: 'ID',
  Vietnam: 'VN',
  India: 'IN',
};

export const COUNTRIES: readonly string[] = Object.keys(CODES);

// A flag emoji: the two letters of the code become two regional indicator symbols.
export function flagOf(country: string): string {
  const code = CODES[country];
  if (!code) return '🌍';
  return String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

// What to draw in a circle when a singer has no photo: the first letters of up to two words
// ("Neil Diamond" -> ND). A leading "The" is ignored, and a name in Chinese, Japanese or Korean
// gives its first character.
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const meaningful = words.length > 1 && words[0]!.toLowerCase() === 'the' ? words.slice(1) : words;
  if (meaningful.length === 0) return '?';
  return meaningful
    .slice(0, 2)
    .map((w) => [...w][0]!.toUpperCase())
    .join('');
}
