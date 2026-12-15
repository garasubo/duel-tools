import { describe, expect, it } from 'vitest';
import { normalizeTurnAndCoin } from './turnOrder';

describe('normalizeTurnAndCoin', () => {
  it('新形式の値はそのまま返す', () => {
    expect(normalizeTurnAndCoin('first', 'heads')).toEqual({ turnOrder: 'first', coinToss: 'heads' });
    expect(normalizeTurnAndCoin('first', 'tails')).toEqual({ turnOrder: 'first', coinToss: 'tails' });
    expect(normalizeTurnAndCoin('second', 'heads')).toEqual({
      turnOrder: 'second',
      coinToss: 'heads',
    });
    expect(normalizeTurnAndCoin('second', 'tails')).toEqual({
      turnOrder: 'second',
      coinToss: 'tails',
    });
  });

  it('旧形式（coinToss なし）は先攻=表、後攻=裏で補う', () => {
    expect(normalizeTurnAndCoin('first', undefined)).toEqual({
      turnOrder: 'first',
      coinToss: 'heads',
    });
    expect(normalizeTurnAndCoin('second', undefined)).toEqual({
      turnOrder: 'second',
      coinToss: 'tails',
    });
  });

  it('coinToss が不正な値でも手番から補う', () => {
    expect(normalizeTurnAndCoin('first', 'edge')).toEqual({ turnOrder: 'first', coinToss: 'heads' });
    expect(normalizeTurnAndCoin('second', null)).toEqual({ turnOrder: 'second', coinToss: 'tails' });
  });

  it('旧形式の third（ゆずられ先攻）はコイン裏・先攻になる', () => {
    expect(normalizeTurnAndCoin('third', undefined)).toEqual({
      turnOrder: 'first',
      coinToss: 'tails',
    });
    expect(normalizeTurnAndCoin('third', 'heads')).toEqual({
      turnOrder: 'first',
      coinToss: 'tails',
    });
  });

  it('解釈できない手番は null', () => {
    expect(normalizeTurnAndCoin('zeroth', 'heads')).toBeNull();
    expect(normalizeTurnAndCoin(undefined, undefined)).toBeNull();
  });
});
