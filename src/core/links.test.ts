// @vitest-environment node
import { parseYouTubeLink } from './links';

const ID = 'dQw4w9WgXcQ';

describe('parseYouTubeLink: accepted formats', () => {
  const accepted: [string, string][] = [
    ['watch', `https://www.youtube.com/watch?v=${ID}`],
    ['watch without www', `https://youtube.com/watch?v=${ID}`],
    ['watch over http', `http://www.youtube.com/watch?v=${ID}`],
    ['youtu.be', `https://youtu.be/${ID}`],
    ['youtu.be with share tracking', `https://youtu.be/${ID}?si=AbCdEf123`],
    ['youtu.be with timestamp', `https://youtu.be/${ID}?t=42`],
    ['mobile', `https://m.youtube.com/watch?v=${ID}`],
    ['mobile with feature param', `https://m.youtube.com/watch?v=${ID}&feature=share`],
    ['shorts', `https://www.youtube.com/shorts/${ID}`],
    ['shorts with trailing slash', `https://youtube.com/shorts/${ID}/`],
    ['shorts with share tracking', `https://youtube.com/shorts/${ID}?si=xyz`],
    ['embed', `https://www.youtube.com/embed/${ID}`],
    ['nocookie embed', `https://www.youtube-nocookie.com/embed/${ID}`],
    ['live', `https://www.youtube.com/live/${ID}`],
    ['YouTube Music', `https://music.youtube.com/watch?v=${ID}`],
    ['watch inside a playlist', `https://www.youtube.com/watch?v=${ID}&list=PL12345&index=3`],
    ['v param not first', `https://www.youtube.com/watch?feature=share&v=${ID}`],
    ['timestamp and fragment', `https://www.youtube.com/watch?v=${ID}&t=1m5s#t=65`],
    ['uppercase host', `HTTPS://WWW.YOUTUBE.COM/watch?v=${ID}`],
    ['no scheme', `youtube.com/watch?v=${ID}`],
    ['no scheme youtu.be', `youtu.be/${ID}`],
    ['surrounding whitespace', `  https://youtu.be/${ID}\n`],
    ['IDs with dash and underscore', 'https://youtu.be/a-b_c-d_e-f'],
  ];

  it.each(accepted)('%s', (_name, input) => {
    const r = parseYouTubeLink(input);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.videoId).toBe(input.includes('a-b_c') ? 'a-b_c-d_e-f' : ID);
  });

  it('finds the link inside shared text (Android share adds a title)', () => {
    const r = parseYouTubeLink(`Queen - Bohemian Rhapsody (Karaoke) https://youtu.be/${ID}?si=zzz`);
    expect(r).toEqual({ ok: true, videoId: ID });
  });

  it('keeps the ID case-sensitive', () => {
    expect(parseYouTubeLink('https://youtu.be/AbCdEfGhIjK')).toEqual({ ok: true, videoId: 'AbCdEfGhIjK' });
  });
});

describe('parseYouTubeLink: rejected input', () => {
  const rejected: [string, string, string][] = [
    ['empty string', '', 'empty'],
    ['whitespace only', '   ', 'empty'],
    ['plain text', 'bohemian rhapsody karaoke', 'not-a-url'],
    ['javascript: URL', 'javascript:alert(1)', 'not-a-url'],
    ['ftp URL', `ftp://youtube.com/watch?v=${ID}`, 'not-a-url'],
    ['another site', `https://vimeo.com/watch?v=${ID}`, 'not-youtube'],
    ['lookalike suffix host', `https://youtube.com.evil.com/watch?v=${ID}`, 'not-youtube'],
    ['lookalike prefix host', `https://notyoutube.com/watch?v=${ID}`, 'not-youtube'],
    ['userinfo trick', `https://youtube.com@evil.com/watch?v=${ID}`, 'not-youtube'],
    ['playlist page', 'https://www.youtube.com/playlist?list=PL12345', 'no-video'],
    ['watch with only a list', 'https://www.youtube.com/watch?list=PL12345', 'no-video'],
    ['channel page', 'https://www.youtube.com/@queenofficial', 'no-video'],
    ['home page', 'https://www.youtube.com/', 'no-video'],
    ['youtu.be without ID', 'https://youtu.be/', 'no-video'],
    ['too short ID', 'https://youtu.be/abc123', 'invalid-id'],
    ['too long ID', `https://youtu.be/${ID}X`, 'invalid-id'],
    ['ID with bad characters', 'https://www.youtube.com/watch?v=dQw4w9WgXc!', 'invalid-id'],
    ['empty v param', 'https://www.youtube.com/watch?v=', 'no-video'],
  ];

  it.each(rejected)('%s', (_name, input, reason) => {
    expect(parseYouTubeLink(input)).toEqual({ ok: false, reason });
  });
});
