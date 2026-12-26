import { describe, expect, it } from 'vitest';
import {
  describeProblem,
  draftFromVideo,
  looksLikeKaraoke,
  parseIsoDuration,
  replacementSong,
  songFromVideo,
  videoProblem,
  type YouTubeVideo,
} from './youtubeVideo';

const video = (over: Partial<YouTubeVideo> = {}): YouTubeVideo => ({
  id: 'dQw4w9WgXcQ',
  title: 'Queen - Bohemian Rhapsody (Karaoke Version)',
  channel: 'Sing King',
  durationSec: 360,
  embeddable: true,
  ageRestricted: false,
  isPublic: true,
  isLive: false,
  ...over,
});

describe('parseIsoDuration', () => {
  it('reads minutes and seconds', () => expect(parseIsoDuration('PT4M13S')).toBe(253));
  it('reads hours', () => expect(parseIsoDuration('PT1H2M3S')).toBe(3723));
  it('reads seconds alone and minutes alone', () => {
    expect(parseIsoDuration('PT45S')).toBe(45);
    expect(parseIsoDuration('PT5M')).toBe(300);
  });
  it('reads days, which YouTube uses for very long streams', () => expect(parseIsoDuration('P1DT1H')).toBe(90000));
  it('gives nothing for text that is not a duration', () => {
    expect(parseIsoDuration('')).toBeNull();
    expect(parseIsoDuration('4:13')).toBeNull();
    expect(parseIsoDuration('PT')).toBeNull();
    expect(parseIsoDuration(undefined)).toBeNull();
  });
  it('treats a live stream with no length (P0D) as zero', () => expect(parseIsoDuration('P0D')).toBe(0));
});

describe('videoProblem', () => {
  it('accepts an ordinary video', () => expect(videoProblem(video())).toBeNull());
  it('refuses a video that cannot be embedded', () => expect(videoProblem(video({ embeddable: false }))).toBe('not-embeddable'));
  it('refuses an age-restricted video', () => expect(videoProblem(video({ ageRestricted: true }))).toBe('age-restricted'));
  it('refuses a private or unlisted-to-us video', () => expect(videoProblem(video({ isPublic: false }))).toBe('not-public'));
  it('refuses a live stream', () => expect(videoProblem(video({ isLive: true }))).toBe('live'));
  it('refuses a video with no length', () => expect(videoProblem(video({ durationSec: 0 }))).toBe('no-duration'));
  it('refuses a video past the length limit and accepts one exactly at it', () => {
    expect(videoProblem(video({ durationSec: 601 }))).toBe('too-long');
    expect(videoProblem(video({ durationSec: 600 }))).toBeNull();
  });
  it('takes the length limit as an argument', () => expect(videoProblem(video({ durationSec: 900 }), 1200)).toBeNull());
  it('reports the most important problem first', () => expect(videoProblem(video({ embeddable: false, durationSec: 9000 }))).toBe('not-embeddable'));
  it('has a plain sentence for every problem', () => {
    for (const p of ['not-embeddable', 'age-restricted', 'not-public', 'live', 'no-duration', 'too-long'] as const) {
      expect(describeProblem(p).length).toBeGreaterThan(10);
    }
  });
});

describe('looksLikeKaraoke', () => {
  it.each([
    'Bohemian Rhapsody (Karaoke Version)',
    'SING KING KARAOKE',
    'Song - KTV',
    'Song instrumental with lyrics',
    '周杰倫 - 晴天 卡拉OK 伴奏',
    '千本桜 カラオケ',
    '노래방 사랑해',
    'Backing track - Song',
    'Sing along: Song',
  ])('accepts %s', (title) => expect(looksLikeKaraoke(title)).toBe(true));
  it.each(['Queen - Bohemian Rhapsody (Official Video)', 'Cat videos 10 hours', ''])('rejects %s', (title) =>
    expect(looksLikeKaraoke(title)).toBe(false),
  );
});

describe('draftFromVideo', () => {
  it('splits "Artist - Title" and drops karaoke decoration', () => {
    const d = draftFromVideo(video());
    expect(d.artist).toBe('Queen');
    expect(d.title).toBe('Bohemian Rhapsody');
  });
  it('drops a trailing "- Karaoke" and square-bracket decoration', () => {
    const d = draftFromVideo(video({ title: 'Abba - Dancing Queen [Karaoke] - Instrumental' }));
    expect(d).toMatchObject({ artist: 'Abba', title: 'Dancing Queen' });
  });
  it('keeps "(Live)", which is a different recording', () => {
    expect(draftFromVideo(video({ title: 'Queen - Radio Ga Ga (Live) (Karaoke)' })).title).toBe('Radio Ga Ga (Live)');
  });
  it('leaves the singer empty when the title has no separator', () => {
    const d = draftFromVideo(video({ title: 'Bohemian Rhapsody Karaoke' }));
    expect(d.artist).toBe('');
    expect(d.title).toBe('Bohemian Rhapsody');
  });
  it('splits on an en dash and keeps later dashes in the title', () => {
    expect(draftFromVideo(video({ title: 'Artist – Song - Part 2 (Karaoke)' }))).toMatchObject({ artist: 'Artist', title: 'Song - Part 2' });
  });
  it('never leaves the title empty', () => {
    expect(draftFromVideo(video({ title: 'Karaoke' })).title).not.toBe('');
  });
  it('guesses the language from the script', () => {
    expect(draftFromVideo(video({ title: '周杰倫 - 晴天 卡拉OK' })).language).toBe('Chinese');
    expect(draftFromVideo(video({ title: '米津玄師 - ありがとう カラオケ' })).language).toBe('Japanese');
    expect(draftFromVideo(video({ title: '아이유 - 좋은 날 노래방' })).language).toBe('Korean');
    expect(draftFromVideo(video({ title: 'สมชาย - เพลง คาราโอเกะ' })).language).toBe('Thai');
    expect(draftFromVideo(video()).language).toBe('English');
  });
  it('starts with no genres', () => expect(draftFromVideo(video()).genres).toEqual([]));
});

describe('songFromVideo', () => {
  const draft = { title: 'Bohemian Rhapsody', artist: 'Queen', language: 'english', genres: ['rock'] };

  it('builds a live song that carries the video id and the YouTube facts', () => {
    const song = songFromVideo(video(), draft, 5_000);
    expect(song).toMatchObject({
      id: 'dQw4w9WgXcQ',
      title: 'Bohemian Rhapsody',
      artist: 'Queen',
      artistKey: 'queen',
      durationSec: 360,
      channel: 'Sing King',
      addedAt: 5_000,
      refreshedAt: 5_000,
      addedBy: 'host',
      status: 'live',
    });
  });
  it('tidies the tags to the known spelling', () => {
    const song = songFromVideo(video(), draft, 0);
    expect(song.language).toBe('English');
    expect(song.genres).toEqual(['Rock']);
  });
  it('trims the typed title and singer', () => {
    expect(songFromVideo(video(), { ...draft, title: '  Hi  ', artist: ' Me ' }, 0)).toMatchObject({ title: 'Hi', artist: 'Me' });
  });
  it('carries the country, decade and voice when the host sets them, trimmed', () => {
    const song = songFromVideo(video(), { ...draft, country: ' United Kingdom ', decade: '1970s', vocal: 'group' }, 0);
    expect(song).toMatchObject({ country: 'United Kingdom', decade: '1970s', vocal: 'group' });
  });
  it('leaves out blank optional fields', () => {
    const song = songFromVideo(video(), { ...draft, country: '  ', decade: '' }, 0);
    expect(Object.keys(song)).not.toContain('country');
    expect(Object.keys(song)).not.toContain('decade');
  });
  it('sets no optional field it was not given', () => {
    const song = songFromVideo(video(), draft, 0);
    expect(Object.keys(song)).not.toContain('country');
    expect(Object.keys(song)).not.toContain('decade');
  });
});

describe('replacementSong', () => {
  const old = songFromVideo(video({ id: 'oldoldoldol' }), { title: 'Bohemian Rhapsody', artist: 'Queen', language: 'English', genres: ['Rock'] }, 1_000);
  const next = video({ id: 'newnewnewne', channel: 'Other Channel', durationSec: 340 });

  it('keeps the host\'s tags and points the song at the new video', () => {
    const song = replacementSong({ ...old, status: 'broken', country: 'United Kingdom' }, next, 9_000);
    expect(song).toMatchObject({
      id: 'newnewnewne', title: 'Bohemian Rhapsody', artist: 'Queen', genres: ['Rock'], country: 'United Kingdom',
      channel: 'Other Channel', durationSec: 340, status: 'live', refreshedAt: 9_000, addedAt: 1_000,
    });
  });
});

describe('songFromVideo by the curator', () => {
  it('marks the song as proposed by the AI', () => {
    const draft = { title: 'Flash', artist: 'Queen', language: 'English', genres: [] };
    expect(songFromVideo(video(), draft, 1, undefined, 'ai').addedBy).toBe('ai');
    expect(songFromVideo(video(), draft, 1).addedBy).toBe('host');
  });
});
