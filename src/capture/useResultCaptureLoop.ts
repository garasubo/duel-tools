import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import {
  LOSS_RESCUE_WINDOW_MS,
  REQUIRED_CONSECUTIVE,
  TENTATIVE_RESCUE_WINDOW_MS,
  averageConfidence,
  getMinConfirmDurationMs,
  getRequiredConsecutive,
} from './captureTiming';
import { canvasToDataUrl } from './captureDebug';
import { isDuelLobby, isDuelResultScreen } from './postDuelDetect';
import { captureLog } from './captureLog';
import { updateResultScreenGate } from './resultScreenGate';
import { DEFAULT_RESULT_ROI } from './types';
import type { DetectionResult, ROI } from './types';

// runOnce の動作モード。状態の所有はワークフロー状態機械（captureWorkflow）側にあり、
// 呼び出し側が現在の phase に応じてモードを渡す。
//  - 'detect': VICTORY/LOSE を OCR し連続一致で候補を確定する
//  - 'gate'  : 結果画面が消えたか（次の検出に進めるか）を判定する
export type ResultScanMode = 'detect' | 'gate';

export interface ResultStreakState {
  lastResult: 'win' | 'loss' | null;
  consecutiveCount: number;
  recentResults: DetectionResult[];
  // 連続一致の途中で検出が空振り（null）したフレーム数。
  // 演出/アニメの 1 フレームで streak が崩れないよう MISS_TOLERANCE まで許容する。
  missCount: number;
  // 現在の streak で最初に同一結果を観測した時刻（ms）。確定の最小経過時間判定に使う。
  // null = まだ一致なし。
  firstMatchAt: number | null;
}

// 連続一致の途中で許容する空振りフレーム数。これを超えると streak をリセットする。
export const MISS_TOLERANCE = 1;

export interface ResultStreakUpdate {
  nextStreak: ResultStreakState;
  lastOcrResult: 'win' | 'loss';
  consecutiveCount: number;
  requiredConsecutiveCount: number;
  pendingResult: DetectionResult | null;
}

export interface ResultCaptureLoop {
  pendingResult: DetectionResult | null;
  lastOcrResult: 'win' | 'loss' | null;
  consecutiveCount: number;
  requiredConsecutiveCount: number;
  hasFirstCandidateFrame: boolean;
  firstCandidateFrameDataUrl: string | null;
  runOnce: (mode: ResultScanMode) => Promise<{ hasCandidate: boolean }>;
  reset: (options?: { clearConfirmedFrame?: boolean }) => void;
  dispose: () => void;
}

interface UseResultCaptureLoopOptions {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  detect: (canvas: HTMLCanvasElement, roi: ROI) => Promise<DetectionResult | null>;
  disposeDetector: () => void;
  // 連続一致で候補が確定したタイミング（pending 到達）。
  onResultPreview?: (result: 'win' | 'loss') => void;
  // 'gate' モードで結果画面が消えたことを検出したタイミング。
  onResultScreenCleared?: () => void;
  detectPostDuelScreen?: (canvas: HTMLCanvasElement) => boolean;
}

export function advanceResultStreak(
  streak: ResultStreakState,
  result: DetectionResult,
  now: number = Date.now(),
): ResultStreakUpdate {
  const isSameResult = result.result === streak.lastResult;
  const recentResults = (isSameResult ? [...streak.recentResults, result] : [result]).slice(
    -REQUIRED_CONSECUTIVE,
  );
  const consecutiveCount = isSameResult ? streak.consecutiveCount + 1 : 1;
  // 同一結果が続く間は最初の一致時刻を保持。結果が変わった/初回なら今回が起点。
  const firstMatchAt = isSameResult && streak.firstMatchAt !== null ? streak.firstMatchAt : now;
  const elapsedMs = now - firstMatchAt;
  const requiredConsecutiveCount = getRequiredConsecutive(result.confidence);
  const minDurationMs = getMinConfirmDurationMs(result.confidence);
  // 確定は「連続回数 ≥ 要求回数」かつ「最小経過時間 ≥ minDurationMs」の両方を満たすとき。
  // 後者により 30fps でも演出フラッシュを誤確定しない（fps 非依存）。
  const pendingResult =
    consecutiveCount >= requiredConsecutiveCount && elapsedMs >= minDurationMs
      ? { ...result, confidence: averageConfidence(recentResults) }
      : null;

  return {
    nextStreak: {
      lastResult: result.result,
      consecutiveCount: pendingResult ? 0 : consecutiveCount,
      recentResults,
      // 本物の同一結果フレームが来たら空振りカウントはリセットする。
      missCount: 0,
      // 確定したら次に備えてウィンドウをリセット。継続中は起点を保持。
      firstMatchAt: pendingResult ? null : firstMatchAt,
    },
    lastOcrResult: result.result,
    consecutiveCount,
    requiredConsecutiveCount,
    pendingResult,
  };
}

const EMPTY_STREAK: ResultStreakState = {
  lastResult: null,
  consecutiveCount: 0,
  recentResults: [],
  missCount: 0,
  firstMatchAt: null,
};

// 検出が空振り（null）したときの streak 遷移。
// 進行中の streak は MISS_TOLERANCE 回まで維持し、それを超えたら EMPTY_STREAK に戻す。
export function applyMissToStreak(streak: ResultStreakState): ResultStreakState {
  if (streak.lastResult === null || streak.consecutiveCount === 0) return EMPTY_STREAK;
  const missCount = streak.missCount + 1;
  return missCount > MISS_TOLERANCE ? EMPTY_STREAK : { ...streak, missCount };
}

// 連続確定に届かなかった検出を保持しておく暫定候補。streak が崩れて破棄された後でも、
// 暗転または負け検出後のリザルト・ロビーへの遷移で確定できる。
export interface TentativeCandidate {
  result: DetectionResult; // 保持中の最良候補（最高信頼度）
  lastSeenAt: number; // 最終観測時刻（ms）
}

// 候補を観測したときに呼ぶ。より高信頼（同値含む）の候補で差し替え、観測時刻を更新する。
// 勝敗が変わったら以前の候補を破棄し、古い負けをロビーで確定しない。
export function trackTentativeCandidate(
  current: TentativeCandidate | null,
  result: DetectionResult,
  now: number,
): TentativeCandidate {
  if (!current || current.result.result !== result.result || result.confidence >= current.result.confidence) {
    return { result, lastSeenAt: now };
  }
  return { ...current, lastSeenAt: now };
}

// 暫定候補が救済窓を過ぎたか。過ぎていれば誤検出とみなして破棄する。
export function isTentativeExpired(
  tentative: TentativeCandidate,
  now: number,
  windowMs = TENTATIVE_RESCUE_WINDOW_MS,
): boolean {
  return now - tentative.lastSeenAt > windowMs;
}

export function checkTentativeRescue(
  candidate: TentativeCandidate,
  now: number,
  isDark: () => boolean,
  isResultScreen: () => boolean,
  isLobby: () => boolean,
): 'dark' | 'result-screen' | 'lobby' | 'expired' | 'wait' {
  const withinDarkWindow = !isTentativeExpired(candidate, now);
  if (withinDarkWindow && isDark()) return 'dark';
  if (candidate.result.result === 'loss' && !isTentativeExpired(candidate, now, LOSS_RESCUE_WINDOW_MS)) {
    if (isResultScreen()) return 'result-screen';
    return isLobby() ? 'lobby' : 'wait';
  }
  return withinDarkWindow ? 'wait' : 'expired';
}

// 判定中の最初の候補と、直近に確定した判定の最初の候補を分けて管理する。
// 画面終了ゲートや記録保存では active だけを破棄し、confirmed はデバッグ保存用に残す。
export interface ResultCandidateFrameState {
  active: string | null;
  confirmed: string | null;
}

export const EMPTY_RESULT_CANDIDATE_FRAME_STATE: ResultCandidateFrameState = {
  active: null,
  confirmed: null,
};

export function rememberFirstCandidateFrame(
  state: ResultCandidateFrameState,
  dataUrl: string | null,
): ResultCandidateFrameState {
  if (state.active !== null || dataUrl === null) return state;
  return { ...state, active: dataUrl };
}

export function confirmFirstCandidateFrame(
  state: ResultCandidateFrameState,
): ResultCandidateFrameState {
  if (state.active === null) return state;
  return { ...state, confirmed: state.active };
}

export function resetActiveCandidateFrame(
  state: ResultCandidateFrameState,
): ResultCandidateFrameState {
  if (state.active === null) return state;
  return { ...state, active: null };
}

export function useResultCaptureLoop({
  canvasRef,
  detect,
  disposeDetector,
  onResultPreview,
  onResultScreenCleared,
  detectPostDuelScreen,
}: UseResultCaptureLoopOptions): ResultCaptureLoop {
  const [pendingResult, setPendingResult] = useState<DetectionResult | null>(null);
  const [lastOcrResult, setLastOcrResult] = useState<'win' | 'loss' | null>(null);
  const [consecutiveCount, setConsecutiveCount] = useState(0);
  const [requiredConsecutiveCount, setRequiredConsecutiveCount] = useState(REQUIRED_CONSECUTIVE);
  const [firstCandidateFrameDataUrl, setFirstCandidateFrameDataUrl] = useState<string | null>(null);

  const streakRef = useRef<ResultStreakState>(EMPTY_STREAK);
  const candidateFrameStateRef = useRef<ResultCandidateFrameState>(
    EMPTY_RESULT_CANDIDATE_FRAME_STATE,
  );
  // 連続確定に届かなかった検出を保持し、暗転・リザルト・ロビーによる救済の対象にする。streak とは独立に生き残る。
  const tentativeRef = useRef<TentativeCandidate | null>(null);
  const clearFrameCountRef = useRef(0);
  const hasCandidateRef = useRef(false);
  const onResultPreviewRef = useRef(onResultPreview);
  const onResultScreenClearedRef = useRef(onResultScreenCleared);
  const detectPostDuelScreenRef = useRef(detectPostDuelScreen);

  useEffect(() => {
    onResultPreviewRef.current = onResultPreview;
  }, [onResultPreview]);

  useEffect(() => {
    onResultScreenClearedRef.current = onResultScreenCleared;
  }, [onResultScreenCleared]);

  useEffect(() => {
    detectPostDuelScreenRef.current = detectPostDuelScreen;
  }, [detectPostDuelScreen]);

  const resetStreak = useCallback(() => {
    streakRef.current = EMPTY_STREAK;
    tentativeRef.current = null;
    clearFrameCountRef.current = 0;
    hasCandidateRef.current = false;
    setLastOcrResult(null);
    setConsecutiveCount(0);
    setRequiredConsecutiveCount(REQUIRED_CONSECUTIVE);
  }, []);

  const rememberCandidateFrame = useCallback((canvas: HTMLCanvasElement) => {
    candidateFrameStateRef.current = rememberFirstCandidateFrame(
      candidateFrameStateRef.current,
      canvasToDataUrl(canvas),
    );
  }, []);

  const confirmCandidateFrame = useCallback(() => {
    candidateFrameStateRef.current = confirmFirstCandidateFrame(candidateFrameStateRef.current);
    setFirstCandidateFrameDataUrl(candidateFrameStateRef.current.confirmed);
  }, []);

  const resetCandidateFrame = useCallback((clearConfirmedFrame: boolean) => {
    candidateFrameStateRef.current = clearConfirmedFrame
      ? EMPTY_RESULT_CANDIDATE_FRAME_STATE
      : resetActiveCandidateFrame(candidateFrameStateRef.current);
    if (clearConfirmedFrame) setFirstCandidateFrameDataUrl(null);
  }, []);

  const reset = useCallback((options?: { clearConfirmedFrame?: boolean }) => {
    setPendingResult(null);
    resetStreak();
    resetCandidateFrame(options?.clearConfirmedFrame === true);
  }, [resetCandidateFrame, resetStreak]);

  const runOnce = useCallback(
    async (mode: ResultScanMode) => {
      const canvas = canvasRef.current;
      if (!canvas) return { hasCandidate: hasCandidateRef.current };

      const result = await detect(canvas, DEFAULT_RESULT_ROI);

      if (mode === 'gate') {
        // 結果画面が消えたことだけを通知し、確定（フォーム反映・レート待ち分岐）は
        // ワークフロー状態機械（captureWorkflow）に委ねる。
        const triggerScreenCleared = (via: 'dark' | 'result-screen' | 'no-text-fallback') => {
          captureLog('result-loop', `gate: screen cleared via ${via} → onResultScreenCleared`);
          onResultScreenClearedRef.current?.();
          setPendingResult(null);
          resetStreak();
          resetCandidateFrame(false);
        };

        // gate 中に結果テキストが見えている = 「画面がまだクリアされていない」と解釈され、
        // この間は onResultPreview を一切呼ばない。次デュエルの Victory がここで観測されると
        // フォームの勝ちが反映されない（有力仮説1）の決定的証拠になるため必ずログする。
        if (result) {
          captureLog('result-loop', 'gate: text still present, NOT emitting preview', {
            result: result.result,
            confidence: result.confidence,
          });
        }

        // 輝度検出: VICTORY テキスト不在 かつ 画面が暗い → デュエル後画面と判定し即確定
        if (!result && detectPostDuelScreenRef.current?.(canvas)) {
          triggerScreenCleared('dark');
          return { hasCandidate: hasCandidateRef.current };
        }

        if (!result && isDuelResultScreen(canvas)) {
          triggerScreenCleared('result-screen');
          return { hasCandidate: hasCandidateRef.current };
        }

        // フォールバック: N フレーム連続でテキストなし
        const gate = updateResultScreenGate(result !== null, clearFrameCountRef.current);
        clearFrameCountRef.current = gate.clearFrameCount;
        if (gate.isReadyForNextDetection) {
          triggerScreenCleared('no-text-fallback');
        }
        return { hasCandidate: hasCandidateRef.current };
      }

      if (!result) {
        const tentative = tentativeRef.current;
        if (tentative) {
          const rescue = checkTentativeRescue(
            tentative,
            Date.now(),
            () => detectPostDuelScreenRef.current?.(canvas) ?? false,
            () => isDuelResultScreen(canvas),
            () => isDuelLobby(canvas),
          );
          if (rescue === 'expired') {
            tentativeRef.current = null;
          } else if (rescue !== 'wait') {
            captureLog('result-loop', `detect: tentative rescue (${rescue}) → onResultPreview`, {
              result: tentative.result.result,
            });
            confirmCandidateFrame();
            resetStreak();
            // 確定（フォーム反映・レート待ち分岐）は gate と同じくワークフローに委譲する。
            onResultPreviewRef.current?.(tentative.result.result);
            // リザルト・ロビーでは既に対戦画面を抜けているので、その場でスコア検出へ進める。
            if (rescue === 'dark') {
              setPendingResult(tentative.result);
            } else {
              onResultScreenClearedRef.current?.();
              setPendingResult(null);
              resetCandidateFrame(false);
            }
            return { hasCandidate: hasCandidateRef.current };
          }
        }

        const next = applyMissToStreak(streakRef.current);
        streakRef.current = next;
        // 完全に崩壊したときだけ候補状態と表示をクリアする。
        // 許容中（streak 維持）は hasCandidate を true のままにして FAST 間隔を保ち、
        // lose フレームを素早く再取得できるようにする。
        if (next.consecutiveCount === 0) {
          hasCandidateRef.current = false;
          setLastOcrResult(null);
          setConsecutiveCount(0);
        }
        return { hasCandidate: hasCandidateRef.current };
      }

      hasCandidateRef.current = true;
      rememberCandidateFrame(canvas);

      const now = Date.now();
      const update = advanceResultStreak(streakRef.current, result, now);
      streakRef.current = update.nextStreak;
      setLastOcrResult(update.lastOcrResult);
      setConsecutiveCount(update.consecutiveCount);
      setRequiredConsecutiveCount(update.requiredConsecutiveCount);

      captureLog('result-loop', 'detect: result text', {
        result: result.result,
        confidence: result.confidence,
        streak: `${update.consecutiveCount}/${update.requiredConsecutiveCount}`,
        pending: update.pendingResult !== null,
      });

      if (update.pendingResult) {
        // 通常確定したので保持中の暫定候補は破棄する。
        tentativeRef.current = null;
        confirmCandidateFrame();
        captureLog('result-loop', 'detect: pendingResult reached → onResultPreview', {
          result: update.pendingResult.result,
        });
        onResultPreviewRef.current?.(update.pendingResult.result);
        setPendingResult(update.pendingResult);
      } else {
        // まだ確定に届かない検出は暫定候補として保持し、暗転・リザルト・ロビーによる救済の対象にする。
        tentativeRef.current = trackTentativeCandidate(tentativeRef.current, result, now);
      }
      return { hasCandidate: hasCandidateRef.current };
    },
    [
      canvasRef,
      confirmCandidateFrame,
      detect,
      rememberCandidateFrame,
      resetCandidateFrame,
      resetStreak,
    ],
  );

  return {
    pendingResult,
    lastOcrResult,
    consecutiveCount,
    requiredConsecutiveCount,
    hasFirstCandidateFrame: firstCandidateFrameDataUrl !== null,
    firstCandidateFrameDataUrl,
    runOnce,
    reset,
    dispose: disposeDetector,
  };
}
