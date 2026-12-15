import { describe, expect, it } from 'vitest';
import { matchesFilter, type FilterState } from './useFilter';
import type { BattleRecord, CoinToss, TurnOrder } from '../types';

const EMPTY: FilterState = {
  ownDeckId: '',
  opponentDeckId: '',
  result: '',
  turnOrder: '',
  coinToss: '',
  dateFrom: '',
  dateTo: '',
};

function record(coinToss: CoinToss, turnOrder: TurnOrder): BattleRecord {
  return {
    id: `${coinToss}-${turnOrder}`,
    createdAt: '2026-04-01T00:00:00.000Z',
    ownDeckId: 'own',
    opponentDeckId: 'opp',
    result: 'win',
    coinToss,
    turnOrder,
    reasonTags: [],
    memo: '',
  };
}

const all = [
  record('heads', 'first'),
  record('heads', 'second'),
  record('tails', 'first'),
  record('tails', 'second'),
];
const ids = (filter: FilterState) => all.filter((r) => matchesFilter(r, filter)).map((r) => r.id);

describe('matchesFilter', () => {
  it('条件なしなら全件', () => {
    expect(ids(EMPTY)).toHaveLength(4);
  });

  it('コイントスフィルタは coinToss で絞り込む', () => {
    expect(ids({ ...EMPTY, coinToss: 'heads' })).toEqual(['heads-first', 'heads-second']);
    expect(ids({ ...EMPTY, coinToss: 'tails' })).toEqual(['tails-first', 'tails-second']);
  });

  it('手番フィルタは turnOrder で絞り込む', () => {
    expect(ids({ ...EMPTY, turnOrder: 'first' })).toEqual(['heads-first', 'tails-first']);
  });

  it('手番フィルタとは AND で組み合わさる', () => {
    expect(ids({ ...EMPTY, coinToss: 'tails', turnOrder: 'first' })).toEqual(['tails-first']);
    expect(ids({ ...EMPTY, coinToss: 'heads', turnOrder: 'second' })).toEqual(['heads-second']);
  });
});
