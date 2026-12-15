import { describe, expect, it } from 'vitest';
import { createDefaultStorage, normalizeStorage } from './storage';

describe('normalizeStorage', () => {
  it('廃止した panelIncludeGrantedFirst は読み込み時に捨てる', () => {
    expect(normalizeStorage({ panelIncludeGrantedFirst: false })).not.toHaveProperty(
      'panelIncludeGrantedFirst',
    );
  });

  it('旧形式の記録（coinToss なし、third）を新形式に変換する', () => {
    const base = {
      createdAt: '2026-04-01T00:00:00.000Z',
      ownDeckId: 'own',
      opponentDeckId: 'opp',
      result: 'win',
      reasonTags: [],
      memo: '',
    };
    const storage = normalizeStorage({
      records: [
        { ...base, id: 'a', turnOrder: 'first' },
        { ...base, id: 'b', turnOrder: 'second' },
        { ...base, id: 'c', turnOrder: 'third' },
        { ...base, id: 'd', turnOrder: 'second', coinToss: 'heads' },
      ],
    });

    expect(storage.records.map((r) => [r.id, r.coinToss, r.turnOrder])).toEqual([
      ['a', 'heads', 'first'],
      ['b', 'tails', 'second'],
      ['c', 'tails', 'first'],
      ['d', 'heads', 'second'],
    ]);
    expect(storage.records[0]).toEqual({ ...base, id: 'a', coinToss: 'heads', turnOrder: 'first' });
  });

  it('空の入力ではoverlay設定を含むデフォルト値を返す', () => {
    expect(normalizeStorage(undefined)).toEqual(createDefaultStorage());
  });

  it('旧ストレージ形式でもoverlay設定を補完する', () => {
    const storage = normalizeStorage({
      records: [],
      ownDecks: [],
      opponentDecks: [],
      knownTags: ['有利展開'],
    });

    expect(storage.knownTags).toEqual(['有利展開']);
    expect(storage.overlayStats).toEqual(createDefaultStorage().overlayStats);
  });

  it('並び替え済みのoverlay設定を保持する', () => {
    const storage = normalizeStorage({
      records: [],
      ownDecks: [],
      opponentDecks: [],
      knownTags: [],
      overlayStats: [
        { id: 'coinToss', visible: true },
        { id: 'overall', visible: true },
        { id: 'asFirst', visible: false },
        { id: 'asSecond', visible: true },
      ],
    });

    expect(storage.overlayStats).toEqual([
      { id: 'coinToss', visible: true },
      { id: 'overall', visible: true },
      { id: 'asFirst', visible: false },
      { id: 'asSecond', visible: true },
      { id: 'matchCount', visible: true },
      { id: 'coinHeads', visible: true },
      { id: 'coinTails', visible: true },
    ]);
  });
});
