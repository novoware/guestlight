// Small private values kept in this browser only: Studio's API keys and search count. Never
// sent to Firestore.

export interface LocalSettings {
  get(name: string): Promise<string | undefined>;
  set(name: string, value: string): Promise<void>;
  remove(name: string): Promise<void>;
}
