import type { CoinToss, TurnOrder } from '../types';
import type { CoinTossDetectionResult } from './coinTossState';
import type { CoinTossScreen } from './coinTossDetect';

export interface ROI {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type DuelCaptureState =
  | 'idle'
  | 'capturing'
  | 'detected'
  | 'waiting-clear'
  | 'waiting-rating'
  | 'waiting-dp';

export interface DetectionResult {
  result: 'win' | 'loss';
  confidence: number;
}

export type TurnOrderDetectionSource = 'coin-toss-ocr' | 'opponent-timeout' | 'in-duel-badge';

export interface TurnOrderDetectionEvent {
  id: number;
  coinToss: CoinToss;
  order: TurnOrder;
  source: TurnOrderDetectionSource;
  detectedAt: number;
}

export interface CoinTossDebugInfo {
  screen: CoinTossScreen | null;
  opponentSelectingDetected: boolean;
  result: CoinTossDetectionResult | null;
  elapsedMs: number;
  updatedAt: number;
}

export interface RatingDetectionEvent {
  id: number;
  rating: number;
  detectedAt: number;
}

// Master Duel 結果画面のデフォルトROI（VICTORY テキストが出る中央帯）
export const DEFAULT_RESULT_ROI: ROI = {
  x: 0.125,
  y: 0.30,
  width: 0.75,
  height: 0.32,
};
