import { clearSession, loadSession, saveSession } from './session';

beforeEach(() => localStorage.clear());

describe('Stage session', () => {
  it('remembers the party across reloads', () => {
    saveSession({ code: 'BCDF', joinKey: 'ABCDEFGH' });
    expect(loadSession()).toEqual({ code: 'BCDF', joinKey: 'ABCDEFGH' });
  });

  it('forgets it when cleared', () => {
    saveSession({ code: 'BCDF', joinKey: 'ABCDEFGH' });
    clearSession();
    expect(loadSession()).toBeNull();
  });

  it('ignores anything that is not a valid code and key', () => {
    localStorage.setItem('guestlight.stage.session', '{"code":"nope","joinKey":"ABCDEFGH"}');
    expect(loadSession()).toBeNull();
    localStorage.setItem('guestlight.stage.session', 'not json');
    expect(loadSession()).toBeNull();
    expect(loadSession()).toBeNull();
  });
});
