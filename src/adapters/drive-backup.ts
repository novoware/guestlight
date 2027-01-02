// Backup over Google Drive (REST v3), in the app's hidden folder (appDataFolder). The scope is
// drive.appdata, so the app can reach nothing else in the host's Drive. Access comes from Google Identity Services, lasts about an hour and is never
// saved. Studio only.

import type { BackupFile } from '../core/backup';
import { BackupError, type Backup } from '../ports/Backup';

const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const FILES = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart';
const FOLDER = 'appDataFolder'; // Drive's name for the hidden folder
const SCRIPT = 'https://accounts.google.com/gsi/client';

interface TokenAnswer {
  access_token?: string;
  expires_in?: number | string;
  scope?: string;
  error?: string;
}

// The part of Google Identity Services used here.
export interface GoogleTokens {
  initTokenClient(config: {
    client_id: string;
    scope: string;
    callback: (answer: TokenAnswer) => void;
    error_callback?: (error: { type?: string }) => void;
  }): { requestAccessToken(options?: { prompt?: string }): void };
}

export interface DriveOptions {
  fetch?: typeof fetch;
  load?: () => Promise<GoogleTokens>;
  now?: () => number;
}

function loadGoogle(): Promise<GoogleTokens> {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT;
    script.async = true;
    script.onload = () => {
      const oauth2 = (window as unknown as { google?: { accounts?: { oauth2?: GoogleTokens } } }).google?.accounts?.oauth2;
      if (oauth2) resolve(oauth2);
      else reject(new BackupError('Google sign-in did not load.'));
    };
    script.onerror = () => {
      script.remove();
      reject(new BackupError('Could not reach Google. Check your connection.'));
    };
    document.head.appendChild(script);
  });
}

export function createDriveBackup(clientId: string, options: DriveOptions = {}): Backup {
  const fetchFn = options.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const load = options.load ?? loadGoogle;
  const now = options.now ?? Date.now;
  let google: GoogleTokens | null = null;
  let loading: Promise<void> | null = null;
  let token: { value: string; until: number } | null = null;

  const prepare = () => {
    loading ??= load().then(
      (loaded) => void (google = loaded),
      (error: unknown) => {
        loading = null; // another try loads it again
        throw error;
      },
    );
    return loading;
  };

  // Nothing is awaited before the window opens, or the browser would block it.
  function connect(): Promise<void> {
    if (token && now() < token.until) return Promise.resolve();
    const tokens = google;
    if (!tokens) {
      void prepare().catch(() => undefined);
      return Promise.reject(new BackupError('Google sign-in is still loading. Try again.'));
    }
    return new Promise((resolve, reject) => {
      tokens
        .initTokenClient({
          client_id: clientId,
          scope: SCOPE,
          callback: (answer) => {
            if (!answer.access_token || !answer.scope?.split(' ').includes(SCOPE)) {
              reject(new BackupError('Access to Drive was not allowed.'));
              return;
            }
            // A minute early, so a request does not set off with a token about to end.
            token = { value: answer.access_token, until: now() + (Number(answer.expires_in) - 60) * 1000 };
            resolve();
          },
          error_callback: (error) =>
            reject(
              new BackupError(
                error.type === 'popup_failed_to_open'
                  ? 'The browser blocked Google’s window. Allow pop-ups and try again.'
                  : 'Google’s window was closed before access was allowed.',
              ),
            ),
        })
        .requestAccessToken({ prompt: '' });
    });
  }

  async function call(url: string, init: RequestInit = {}): Promise<Response> {
    if (!token) throw new BackupError('Please sign in to Google Drive again.');
    let response: Response;
    try {
      response = await fetchFn(url, { ...init, headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${token.value}` } });
    } catch {
      throw new BackupError('Could not reach Google Drive. Check your connection.');
    }
    if (response.ok) return response;
    if (response.status === 401) {
      token = null;
      throw new BackupError('Please sign in to Google Drive again.');
    }
    const body = await response.text().catch(() => '');
    if (/has not been used|is disabled|accessNotConfigured/i.test(body)) {
      throw new BackupError('The Google Drive API is not turned on for this project.');
    }
    if (/storageQuota/i.test(body)) throw new BackupError('Your Google Drive is full.');
    throw new BackupError(`Google Drive answered with an error (${response.status}).`);
  }

  return {
    prepare,
    connect,

    async save(name, text) {
      const boundary = 'guestlight-backup-part';
      const part = (content: string) => `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${content}\r\n`;
      await call(UPLOAD, {
        method: 'POST',
        headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
        body: `${part(JSON.stringify({ name, parents: [FOLDER] }))}${part(text)}--${boundary}--`,
      });
    },

    async list(): Promise<BackupFile[]> {
      const params = new URLSearchParams({ spaces: FOLDER, fields: 'files(id,name,createdTime)', orderBy: 'createdTime desc', pageSize: '100' });
      const body = (await (await call(`${FILES}?${params}`)).json()) as { files?: { id: string; name: string; createdTime: string }[] };
      return (body.files ?? []).map((f) => ({ id: f.id, name: f.name, createdAt: Date.parse(f.createdTime) }));
    },

    async read(id) {
      return (await call(`${FILES}/${id}?alt=media`)).text();
    },

    async remove(id) {
      await call(`${FILES}/${id}`, { method: 'DELETE' });
    },
  };
}
