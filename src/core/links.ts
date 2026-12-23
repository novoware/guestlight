// YouTube link parsing: turns whatever a guest pastes into a video ID, or says why not.
// It only reads the text. Whether the video exists or can be embedded is the YouTube Data API's job.

export type LinkFailure =
  | 'empty' // nothing was pasted
  | 'not-a-url' // text that doesn't look like a web link
  | 'not-youtube' // a link to some other site
  | 'no-video' // a YouTube page that isn't one video (playlist, channel, home)
  | 'invalid-id'; // a video-looking link whose ID is malformed

export type LinkResult = { ok: true; videoId: string } | { ok: false; reason: LinkFailure };

// What to tell someone whose pasted text is not a usable video link.
export function describeLinkFailure(reason: LinkFailure): string {
  switch (reason) {
    case 'empty':
      return 'Paste a YouTube link first.';
    case 'not-a-url':
      return 'That does not look like a link.';
    case 'not-youtube':
      return 'That link is not from YouTube.';
    case 'no-video':
      return 'That link is not a single video. It may be a playlist or a channel.';
    case 'invalid-id':
      return 'That YouTube link looks cut off.';
  }
}

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);
const SHORT_HOSTS = new Set(['youtu.be', 'www.youtu.be']);

// Path prefixes whose next segment is the video ID: /shorts/ID, /embed/ID, /live/ID, /v/ID.
const ID_PREFIXES = new Set(['shorts', 'embed', 'live', 'v']);

const fail = (reason: LinkFailure): LinkResult => ({ ok: false, reason });

// Shares often carry text around the link ("Song title https://youtu.be/..."), so pick the token to parse.
function pickToken(input: string): string | null {
  const tokens = input.split(/\s+/);
  const token = tokens.find((t) => /youtu/i.test(t)) ?? (tokens.length === 1 ? tokens[0] : undefined);
  if (!token) return null;
  const cleaned = token.replace(/[)\].,;!?'"]+$/, '');
  return cleaned.includes('.') || cleaned.includes('://') ? cleaned : null;
}

function toUrl(token: string): URL | null {
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(token) ? token : `https://${token}`;
  try {
    return new URL(withScheme);
  } catch {
    return null;
  }
}

export function parseYouTubeLink(input: string): LinkResult {
  const text = input.trim();
  if (!text) return fail('empty');

  const token = pickToken(text);
  if (!token) return fail('not-a-url');
  const url = toUrl(token);
  if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:')) return fail('not-a-url');

  const host = url.hostname.toLowerCase();
  const segments = url.pathname.split('/').filter(Boolean);

  let candidate: string | undefined;
  if (SHORT_HOSTS.has(host)) {
    candidate = segments[0];
  } else if (YOUTUBE_HOSTS.has(host)) {
    if (segments[0] === 'watch') candidate = url.searchParams.get('v') ?? undefined;
    else if (segments[0] && ID_PREFIXES.has(segments[0])) candidate = segments[1];
  } else {
    return fail('not-youtube');
  }

  if (!candidate) return fail('no-video');
  if (!VIDEO_ID.test(candidate)) return fail('invalid-id');
  return { ok: true, videoId: candidate };
}
