import type { CoinToss, TurnOrder } from '../types';
import type { CoinTossScreen } from './coinTossDetect';

export interface CoinTossDetectionResult {
  coinToss: CoinToss;
  turnOrder: TurnOrder;
}

export interface CoinTossDetectionState {
  opponentSelectingDetected: boolean;
  result: CoinTossDetectionResult | null;
}

export const INITIAL_COIN_TOSS_STATE: CoinTossDetectionState = {
  opponentSelectingDetected: false,
  result: null,
};

export function updateCoinTossState(
  state: CoinTossDetectionState,
  screen: CoinTossScreen | null,
): CoinTossDetectionState {
  if (state.result !== null) return state;
  if (screen === null) return state;

  switch (screen) {
    case 'user-selecting':
      // コイントス勝ち: ユーザーが選択できる → コイン表・先攻とみなす
      return { ...state, result: { coinToss: 'heads', turnOrder: 'first' } };

    case 'opponent-selecting':
      return { ...state, opponentSelectingDetected: true };

    case 'you-are-first':
      // 相手が選択中の後に先攻 → コイン裏・先攻（ゆずられた先攻）
      // 相手が選択中を見ずに先攻 → コイン表・先攻（coin_win_001を逃した場合）
      return {
        ...state,
        result: {
          coinToss: state.opponentSelectingDetected ? 'tails' : 'heads',
          turnOrder: 'first',
        },
      };

    case 'you-are-second':
      return { ...state, result: { coinToss: 'tails', turnOrder: 'second' } };
  }
}
