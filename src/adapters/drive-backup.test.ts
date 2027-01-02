// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { createDriveBackup, type GoogleTokens } from './drive-backup';

const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function setup(answers: Response[] = [], grant: Record<string, unknown> = { access_token: 't1', expires_in: 3600, scope: SCOPE }) {
  let now = 1_000_000;
  const asked = vi.fn();
  const tokens: GoogleTokens = {
    initTokenClient: ({ callback }) => ({
      requestAccessToken: () => {
        asked();
        callback(grant);
      },
    }),
  };
  const fetchFn = vi.fn(async (_url: string, _init?: RequestInit) => answers.shift() ?? json({}));
  const backup = createDriveBackup('client', { fetch: fetchFn as typeof fetch, load: async () => tokens, now: () => now });
  const ready = async () => {
    await backup.prepare();
    await backup.connect();
  };
  return { backup, fetchFn, asked, ready, later: (ms: number) => (now += ms) };
}

const urls = (fetchFn: ReturnType<typeof setup>['fetchFn']) => fetchFn.mock.calls.map((c) => decodeURIComponent(c[0].replace(/\+/g, ' ')));

describe('Drive backup', () => {
  it('asks Google once, and again when the access has run out', async () => {
    const { backup, asked, ready, later } = setup();
    await ready();
    await backup.connect();
    expect(asked).toHaveBeenCalledTimes(1);
    later(3600_000);
    await backup.connect();
    expect(asked).toHaveBeenCalledTimes(2);
  });

  it('says so when access to Drive was not allowed', async () => {
    const { ready } = setup([], { access_token: 't', expires_in: 3600, scope: 'openid' });
    await expect(ready()).rejects.toThrow('not allowed');
  });

  it('saves into the hidden folder with the token', async () => {
    const { backup, fetchFn, ready } = setup([json({ id: 'f' })]);
    await ready();
    await backup.save('a.json', '{"songs":[]}');
    const upload = fetchFn.mock.calls[0]!;
    expect(upload[0]).toContain('/upload/drive/v3/files?uploadType=multipart');
    expect(upload[1]!.body).toContain('"parents":["appDataFolder"]');
    expect(upload[1]!.body).toContain('{"songs":[]}');
    expect((upload[1]!.headers as Record<string, string>).Authorization).toBe('Bearer t1');
  });

  it('lists the hidden folder’s files with when they were made', async () => {
    const { backup, fetchFn, ready } = setup([json({ files: [{ id: 'f', name: 'a.json', createdTime: '2027-01-02T00:00:00Z' }] })]);
    await ready();
    expect(await backup.list()).toEqual([{ id: 'f', name: 'a.json', createdAt: Date.UTC(2027, 0, 2) }]);
    expect(urls(fetchFn)[0]).toContain('spaces=appDataFolder');
  });

  it('reads and removes a file', async () => {
    const { backup, fetchFn, ready } = setup([new Response('text'), new Response(null, { status: 204 })]);
    await ready();
    expect(await backup.read('f')).toBe('text');
    await backup.remove('f');
    expect(urls(fetchFn)[0]).toContain('/files/f?alt=media');
    expect(fetchFn.mock.calls[1]![1]!.method).toBe('DELETE');
  });

  it('explains a refusal, and asks again after the token is rejected', async () => {
    const off = setup([json({ error: { message: 'Drive API has not been used in project 1' } }, 403)]);
    await off.ready();
    await expect(off.backup.read('f')).rejects.toThrow('not turned on');
    const { backup, asked, ready } = setup([json({}, 401)]);
    await ready();
    await expect(backup.read('f')).rejects.toThrow('sign in');
    await backup.connect();
    expect(asked).toHaveBeenCalledTimes(2);
  });
});
