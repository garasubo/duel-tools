import { describe, it, expect } from 'vitest';
import {
  applyDraftToOverlayStats,
  calcBreakdown,
  calcWLD,
  computeOpponentDeckStats,
} from './useStats';
import type { WinLoss } from './useStats';
import type { BattleRecord, Deck } from '../types';

function makeRecord(
  overrides: Partial<BattleRecord> & Pick<BattleRecord, 'result' | 'turnOrder'>,
): BattleRecord {
  return {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    ownDeckId: 'deck-own',
    opponentDeckId: 'deck-opp',
    reasonTags: [],
    memo: '',
    // コイン未指定のときは手番から補う（先攻=表、後攻=裏）
    coinToss: overrides.turnOrder === 'first' ? 'heads' : 'tails',
    ...overrides,
  };
}

describe('calcWLD', () => {
  it('空配列のとき全て0でwinRate=0', () => {
    const result = calcWLD([]);
    expect(result).toEqual({ win: 0, loss: 0, total: 0, winRate: 0 });
  });

  it('全勝のときwinRate=1', () => {
    const records = [
      makeRecord({ result: 'win', turnOrder: 'first' }),
      makeRecord({ result: 'win', turnOrder: 'second' }),
    ];
    const result = calcWLD(records);
    expect(result).toEqual({ win: 2, loss: 0, total: 2, winRate: 1 });
  });

  it('全敗のときwinRate=0', () => {
    const records = [
      makeRecord({ result: 'loss', turnOrder: 'first' }),
      makeRecord({ result: 'loss', turnOrder: 'second' }),
    ];
    const result = calcWLD(records);
    expect(result).toEqual({ win: 0, loss: 2, total: 2, winRate: 0 });
  });

  it('3勝1敗のとき正しく集計される', () => {
    const records = [
      makeRecord({ result: 'win', turnOrder: 'first' }),
      makeRecord({ result: 'win', turnOrder: 'first' }),
      makeRecord({ result: 'win', turnOrder: 'second' }),
      makeRecord({ result: 'loss', turnOrder: 'second' }),
    ];
    const result = calcWLD(records);
    expect(result.win).toBe(3);
    expect(result.loss).toBe(1);
    expect(result.total).toBe(4);
    expect(result.winRate).toBeCloseTo(3 / 4);
  });
});

describe('computeOpponentDeckStats', () => {
  const opponentDecks: Deck[] = [
    { id: 'opp-a', name: 'デッキA' },
    { id: 'opp-b', name: 'デッキB' },
  ];

  it('相手デッキ単位でグループ化し、試合数の降順で並ぶ', () => {
    const records = [
      makeRecord({ result: 'win', turnOrder: 'first', opponentDeckId: 'opp-a' }),
      makeRecord({ result: 'loss', turnOrder: 'second', opponentDeckId: 'opp-a' }),
      makeRecord({ result: 'win', turnOrder: 'first', opponentDeckId: 'opp-a' }),
      makeRecord({ result: 'loss', turnOrder: 'second', opponentDeckId: 'opp-b' }),
    ];
    const stats = computeOpponentDeckStats(records, opponentDecks);

    expect(stats.map((s) => s.deckId)).toEqual(['opp-a', 'opp-b']);
    const a = stats[0];
    expect(a.deckName).toBe('デッキA');
    expect(a.overall).toEqual({ win: 2, loss: 1, total: 3, winRate: 2 / 3 });
    expect(a.asFirst).toEqual({ win: 2, loss: 0, total: 2, winRate: 1 });
    expect(a.asSecond).toEqual({ win: 0, loss: 1, total: 1, winRate: 0 });
  });

  it('空文字・未登録idはまとめて「不明」バケットになる', () => {
    const records = [
      makeRecord({ result: 'win', turnOrder: 'first', opponentDeckId: '' }),
      makeRecord({ result: 'loss', turnOrder: 'second', opponentDeckId: 'deleted-deck' }),
      makeRecord({ result: 'win', turnOrder: 'first', opponentDeckId: 'opp-a' }),
    ];
    const stats = computeOpponentDeckStats(records, opponentDecks);

    const unknown = stats.find((s) => s.deckId === '');
    expect(unknown).toBeDefined();
    expect(unknown!.deckName).toBe('不明');
    expect(unknown!.overall.total).toBe(2);
    expect(unknown!.overall.win).toBe(1);
    expect(unknown!.overall.loss).toBe(1);
  });

  it('「不明」は試合数が最多でも常に最下部に並ぶ', () => {
    const records = [
      // 不明: 3戦（最多）
      makeRecord({ result: 'win', turnOrder: 'first', opponentDeckId: '' }),
      makeRecord({ result: 'win', turnOrder: 'first', opponentDeckId: '' }),
      makeRecord({ result: 'loss', turnOrder: 'second', opponentDeckId: 'deleted' }),
      // opp-a: 2戦
      makeRecord({ result: 'win', turnOrder: 'first', opponentDeckId: 'opp-a' }),
      makeRecord({ result: 'loss', turnOrder: 'second', opponentDeckId: 'opp-a' }),
      // opp-b: 1戦
      makeRecord({ result: 'win', turnOrder: 'first', opponentDeckId: 'opp-b' }),
    ];
    const stats = computeOpponentDeckStats(records, opponentDecks);

    expect(stats.map((s) => s.deckId)).toEqual(['opp-a', 'opp-b', '']);
    expect(stats[stats.length - 1].deckName).toBe('不明');
  });

  it('コイン裏・先攻も先攻に含まれ、コイン裏に数えられる', () => {
    const records = [
      makeRecord({ result: 'win', coinToss: 'tails', turnOrder: 'first', opponentDeckId: 'opp-a' }),
      makeRecord({ result: 'win', coinToss: 'heads', turnOrder: 'first', opponentDeckId: 'opp-a' }),
    ];

    const stats = computeOpponentDeckStats(records, opponentDecks);
    expect(stats[0].asFirst.total).toBe(2);
    expect(stats[0].asFirst.win).toBe(2);
    expect(stats[0].coinHeads.total).toBe(1);
    expect(stats[0].coinTails.total).toBe(1);
  });

  it('対戦データが無いとき空配列を返す', () => {
    expect(computeOpponentDeckStats([], opponentDecks)).toEqual([]);
  });
});

describe('applyDraftToOverlayStats', () => {
  // 確定済み: 全体2勝2敗 / 先攻1勝1敗 / 後攻1勝1敗 / コイン2勝2敗
  const confirmedCount = 4;
  const baseStats = {
    overall: { win: 2, loss: 2, total: 4, winRate: 0.5 } as WinLoss,
    asFirst: { win: 1, loss: 1, total: 2, winRate: 0.5 } as WinLoss,
    asSecond: { win: 1, loss: 1, total: 2, winRate: 0.5 } as WinLoss,
    coinHeads: { win: 1, loss: 1, total: 2, winRate: 0.5 } as WinLoss,
    coinTails: { win: 1, loss: 1, total: 2, winRate: 0.5 } as WinLoss,
    coinToss: { win: 2, loss: 2, total: 4, winRate: 0.5 } as WinLoss,
  };

  it('入力途中が空のとき確定値をそのまま返す', () => {
    const result = applyDraftToOverlayStats(confirmedCount, baseStats, {
      coinToss: null,
      turnOrder: null,
      result: null,
    });
    expect(result.matchCount).toBe(4);
    expect(result.overall).toEqual(baseStats.overall);
    expect(result.asFirst).toEqual(baseStats.asFirst);
    expect(result.asSecond).toEqual(baseStats.asSecond);
    expect(result.coinToss).toEqual(baseStats.coinToss);
  });

  it('コイン表のみ(手番・勝敗未入力)は試合数とコインのみ反映', () => {
    const result = applyDraftToOverlayStats(confirmedCount, baseStats, {
      coinToss: 'heads',
      turnOrder: null,
      result: null,
    });
    expect(result.matchCount).toBe(5);
    expect(result.coinToss.win).toBe(3);
    expect(result.coinToss.loss).toBe(2);
    expect(result.coinToss.winRate).toBeCloseTo(3 / 5);
    // 勝敗未確定なので全体/先攻/後攻/コイン表/コイン裏は不変
    expect(result.overall).toEqual(baseStats.overall);
    expect(result.coinHeads).toEqual(baseStats.coinHeads);
    expect(result.coinTails).toEqual(baseStats.coinTails);
    expect(result.asFirst).toEqual(baseStats.asFirst);
    expect(result.asSecond).toEqual(baseStats.asSecond);
  });

  it('手番のみ(コイン・勝敗未入力)は試合数のみ反映', () => {
    const result = applyDraftToOverlayStats(confirmedCount, baseStats, {
      coinToss: null,
      turnOrder: 'first',
      result: null,
    });
    expect(result.matchCount).toBe(5);
    expect(result.coinToss).toEqual(baseStats.coinToss);
    expect(result.asFirst).toEqual(baseStats.asFirst);
  });

  it('コイン表・先攻・勝ちのとき全体と先攻にも反映される', () => {
    const result = applyDraftToOverlayStats(confirmedCount, baseStats, {
      coinToss: 'heads',
      turnOrder: 'first',
      result: 'win',
    });
    expect(result.matchCount).toBe(5);
    expect(result.coinToss.win).toBe(3);
    expect(result.overall.win).toBe(3);
    expect(result.overall.total).toBe(5);
    expect(result.overall.winRate).toBeCloseTo(3 / 5);
    expect(result.asFirst.win).toBe(2);
    expect(result.asFirst.total).toBe(3);
    expect(result.coinHeads.win).toBe(2);
    expect(result.coinHeads.total).toBe(3);
    // 後攻・コイン裏は不変
    expect(result.asSecond).toEqual(baseStats.asSecond);
    expect(result.coinTails).toEqual(baseStats.coinTails);
  });

  it('コイン裏・後攻・負けのとき全体と後攻にも反映される', () => {
    const result = applyDraftToOverlayStats(confirmedCount, baseStats, {
      coinToss: 'tails',
      turnOrder: 'second',
      result: 'loss',
    });
    expect(result.matchCount).toBe(5);
    expect(result.coinToss.loss).toBe(3);
    expect(result.overall.loss).toBe(3);
    expect(result.overall.total).toBe(5);
    expect(result.asSecond.loss).toBe(2);
    expect(result.asSecond.total).toBe(3);
    expect(result.coinTails.loss).toBe(2);
    expect(result.coinTails.total).toBe(3);
    expect(result.asFirst).toEqual(baseStats.asFirst);
    expect(result.coinHeads).toEqual(baseStats.coinHeads);
  });

  it('勝敗のみ(コイン・手番未入力)は試合数と全体のみ反映', () => {
    const result = applyDraftToOverlayStats(confirmedCount, baseStats, {
      coinToss: null,
      turnOrder: null,
      result: 'win',
    });
    expect(result.matchCount).toBe(5);
    expect(result.overall.win).toBe(3);
    expect(result.overall.total).toBe(5);
    // コイン・手番が未確定なのでコイン/先攻/後攻は不変
    expect(result.coinToss).toEqual(baseStats.coinToss);
    expect(result.coinHeads).toEqual(baseStats.coinHeads);
    expect(result.coinTails).toEqual(baseStats.coinTails);
    expect(result.asFirst).toEqual(baseStats.asFirst);
    expect(result.asSecond).toEqual(baseStats.asSecond);
  });

  it('コイン裏・先攻・勝ちは先攻とコイン裏に反映され、コインは負け扱い', () => {
    const result = applyDraftToOverlayStats(confirmedCount, baseStats, {
      coinToss: 'tails',
      turnOrder: 'first',
      result: 'win',
    });
    expect(result.asFirst.win).toBe(2);
    expect(result.asFirst.total).toBe(3);
    expect(result.coinToss.loss).toBe(3);
    expect(result.coinTails.win).toBe(2);
    expect(result.coinTails.total).toBe(3);
    expect(result.asSecond).toEqual(baseStats.asSecond);
    expect(result.coinHeads).toEqual(baseStats.coinHeads);
  });

  it('コイン表・後攻・勝ちは後攻とコイン表に反映される', () => {
    const result = applyDraftToOverlayStats(confirmedCount, baseStats, {
      coinToss: 'heads',
      turnOrder: 'second',
      result: 'win',
    });
    expect(result.asSecond.win).toBe(2);
    expect(result.coinHeads.win).toBe(2);
    expect(result.coinToss.win).toBe(3);
    expect(result.asFirst).toEqual(baseStats.asFirst);
    expect(result.coinTails).toEqual(baseStats.coinTails);
  });
});

describe('calcBreakdown', () => {
  const records = [
    makeRecord({ result: 'win', coinToss: 'heads', turnOrder: 'first' }),
    makeRecord({ result: 'loss', coinToss: 'heads', turnOrder: 'first' }),
    makeRecord({ result: 'win', coinToss: 'tails', turnOrder: 'second' }),
    makeRecord({ result: 'loss', coinToss: 'tails', turnOrder: 'second' }),
    makeRecord({ result: 'win', coinToss: 'tails', turnOrder: 'first' }),
    makeRecord({ result: 'loss', coinToss: 'heads', turnOrder: 'second' }),
  ];

  it('コイン表/裏は coinToss で分け、合計が全体と一致する', () => {
    const b = calcBreakdown(records);
    expect(b.coinHeads).toEqual({ win: 1, loss: 2, total: 3, winRate: 1 / 3 });
    expect(b.coinTails).toEqual({ win: 2, loss: 1, total: 3, winRate: 2 / 3 });
    expect(b.coinHeads.total + b.coinTails.total).toBe(records.length);
  });

  it('先攻/後攻は turnOrder で分け、合計が全体と一致する', () => {
    const b = calcBreakdown(records);
    expect(b.asFirst).toEqual({ win: 2, loss: 1, total: 3, winRate: 2 / 3 });
    expect(b.asSecond).toEqual({ win: 1, loss: 2, total: 3, winRate: 1 / 3 });
  });
});
