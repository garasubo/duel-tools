import type { AppStorage, BattleRecord, Deck } from "../types";

interface DerivedSnapshot {
  latestRecord: BattleRecord | null;
  usedOwnDeckIds: ReadonlySet<string>;
  usedOpponentDeckIds: ReadonlySet<string>;
  usedTags: ReadonlySet<string>;
  opponentDecksByUsage: Deck[];
}

const cache = new WeakMap<AppStorage, Partial<DerivedSnapshot>>();

function getSlot(state: AppStorage): Partial<DerivedSnapshot> {
  let slot = cache.get(state);
  if (!slot) {
    slot = {};
    cache.set(state, slot);
  }
  return slot;
}

export function selectLatestRecord(state: AppStorage): BattleRecord | null {
  const slot = getSlot(state);
  if (slot.latestRecord !== undefined) return slot.latestRecord;
  const records = state.records;
  let latest: BattleRecord | null = null;
  for (const r of records) {
    if (!latest || r.createdAt > latest.createdAt) {
      latest = r;
    }
  }
  slot.latestRecord = latest;
  return latest;
}

export function selectUsedOwnDeckIds(state: AppStorage): ReadonlySet<string> {
  const slot = getSlot(state);
  if (slot.usedOwnDeckIds) return slot.usedOwnDeckIds;
  const set = new Set<string>();
  for (const r of state.records) set.add(r.ownDeckId);
  slot.usedOwnDeckIds = set;
  return set;
}

export function selectUsedOpponentDeckIds(state: AppStorage): ReadonlySet<string> {
  const slot = getSlot(state);
  if (slot.usedOpponentDeckIds) return slot.usedOpponentDeckIds;
  const set = new Set<string>();
  for (const r of state.records) {
    if (r.opponentDeckId !== "") set.add(r.opponentDeckId);
  }
  slot.usedOpponentDeckIds = set;
  return set;
}

export function selectUsedTags(state: AppStorage): ReadonlySet<string> {
  const slot = getSlot(state);
  if (slot.usedTags) return slot.usedTags;
  const set = new Set<string>();
  for (const r of state.records) {
    for (const t of r.reasonTags) set.add(t);
  }
  slot.usedTags = set;
  return set;
}

/**
 * 相手デッキを対戦記録での使用回数が多い順に並べる。
 * 同数の場合は登録順を維持する。
 */
export function selectOpponentDecksByUsage(state: AppStorage): Deck[] {
  const slot = getSlot(state);
  if (slot.opponentDecksByUsage) return slot.opponentDecksByUsage;
  const counts = new Map<string, number>();
  for (const r of state.records) {
    if (r.opponentDeckId === "") continue;
    counts.set(r.opponentDeckId, (counts.get(r.opponentDeckId) ?? 0) + 1);
  }
  const sorted = state.opponentDecks
    .map((deck, index) => ({ deck, index, count: counts.get(deck.id) ?? 0 }))
    .sort((a, b) => b.count - a.count || a.index - b.index)
    .map(({ deck }) => deck);
  slot.opponentDecksByUsage = sorted;
  return sorted;
}
