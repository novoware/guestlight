// The name and emoji a guest picked, remembered on this phone so the next party is one tap.

const KEY = 'guestlight.remote.profile';

export const AVATARS = ['🎤', '🎸', '🥁', '🎹', '🎷', '🎺', '🦄', '🐯', '🐼', '🐑', '🦊', '🌟'];
export const MAX_NAME = 24;

export interface Profile {
  name: string;
  avatar: string;
}

export function loadProfile(storage: Storage = localStorage): Profile {
  try {
    const value = JSON.parse(storage.getItem(KEY) ?? 'null') as Partial<Profile> | null;
    return {
      name: typeof value?.name === 'string' ? value.name.slice(0, MAX_NAME) : '',
      avatar: typeof value?.avatar === 'string' && AVATARS.includes(value.avatar) ? value.avatar : AVATARS[0]!,
    };
  } catch {
    return { name: '', avatar: AVATARS[0]! };
  }
}

export function saveProfile(profile: Profile, storage: Storage = localStorage): void {
  storage.setItem(KEY, JSON.stringify(profile));
}
