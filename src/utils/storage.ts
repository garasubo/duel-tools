import type { AppStorage, BattleRecord, PanelDateFilter, PanelDateFilterType } from '../types';
import { normalizeOverlayStatSettings } from './overlayStats';
import { normalizeTurnAndCoin } from './turnOrder';

const PANEL_DATE_FILTER_TYPES: PanelDateFilterType[] = ['none', 'today', 'last7days', 'last30days', 'since'];

function normalizePanelDateFilter(value: unknown): PanelDateFilter {
  if (typeof value !== 'object' || value === null) return { type: 'none' };
  const v = value as Record<string, unknown>;
  const type = PANEL_DATE_FILTER_TYPES.includes(v.type as PanelDateFilterType)
    ? (v.type as PanelDateFilterType)
    : 'none';
  const sinceDate = typeof v.sinceDate === 'string' ? v.sinceDate : undefined;
  return { type, sinceDate };
}

// 旧形式（turnOrder: first/second/third、coinToss なし）の記録を新形式に変換する。
// 解釈できない値の記録はそのまま残す。
function migrateRecord(record: BattleRecord): BattleRecord {
  if (typeof record !== 'object' || record === null) return record;
  const normalized = normalizeTurnAndCoin(record.turnOrder, record.coinToss);
  if (!normalized) return record;
  if (normalized.turnOrder === record.turnOrder && normalized.coinToss === record.coinToss) {
    return record;
  }
  return { ...record, ...normalized };
}

export function createDefaultStorage(): AppStorage {
  return {
    records: [],
    ownDecks: [],
    opponentDecks: [],
    knownTags: [],
    overlayStats: normalizeOverlayStatSettings(undefined),
    panelDateFilter: { type: 'none' },
  };
}

export function normalizeStorage(value: unknown): AppStorage {
  const defaults = createDefaultStorage();

  if (typeof value !== 'object' || value === null) {
    return defaults;
  }

  const parsed = value as Partial<AppStorage>;
  return {
    records: Array.isArray(parsed.records) ? parsed.records.map(migrateRecord) : defaults.records,
    ownDecks: Array.isArray(parsed.ownDecks)
      ? parsed.ownDecks
      : defaults.ownDecks,
    opponentDecks: Array.isArray(parsed.opponentDecks)
      ? parsed.opponentDecks
      : defaults.opponentDecks,
    knownTags: Array.isArray(parsed.knownTags)
      ? parsed.knownTags
      : defaults.knownTags,
    overlayStats: normalizeOverlayStatSettings(parsed.overlayStats),
    panelDateFilter: normalizePanelDateFilter(parsed.panelDateFilter),
  };
}
