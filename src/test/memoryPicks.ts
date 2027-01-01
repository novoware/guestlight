import { mergePick, type GuestPick } from '../core/linkSongs';
import type { GuestPicks } from '../ports/GuestPicks';

// GuestPicks for tests: keeps the picks in memory, per host, and records what was written.
export interface MemoryGuestPicks extends GuestPicks {
  stored(hostUid: string): GuestPick[];
  recorded: { hostUid: string; pick: GuestPick }[];
  failWith(error: Error | null): void;
}

export function createMemoryGuestPicks(initial: Record<string, GuestPick[]> = {}): MemoryGuestPicks {
  const byHost = new Map(Object.entries(initial).map(([host, picks]) => [host, new Map(picks.map((p) => [p.id, p]))]));
  const recorded: MemoryGuestPicks['recorded'] = [];
  let failure: Error | null = null;
  const of = (host: string) => {
    if (!byHost.has(host)) byHost.set(host, new Map());
    return byHost.get(host)!;
  };
  const sorted = (host: string) => [...of(host).values()].sort((a, b) => b.sungAt - a.sungAt);
  return {
    recorded,
    stored: sorted,
    failWith(error) {
      failure = error;
    },
    async record(hostUid, pick) {
      if (failure) throw failure;
      recorded.push({ hostUid, pick });
      const picks = of(hostUid);
      const existing = picks.get(pick.id);
      picks.set(pick.id, existing ? mergePick(existing, pick) : pick);
    },
    async list(hostUid) {
      if (failure) throw failure;
      return sorted(hostUid);
    },
    async dismiss(hostUid, id) {
      if (failure) throw failure;
      of(hostUid).delete(id);
    },
    async removeOlderThan(hostUid, before) {
      if (failure) throw failure;
      for (const p of sorted(hostUid)) if (p.sungAt < before) of(hostUid).delete(p.id);
    },
  };
}
