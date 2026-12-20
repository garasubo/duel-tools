import type { ImageLike, Worker } from 'tesseract.js';
import {
  brightTextDensityInRoi,
  buildOcrInput,
  hasResultScreenText,
  type ImagePixels,
  readImagePixels,
  roiToRectangle,
} from './ocrDetect';
import { recordSample } from './captureProfiler';
import type { ROI } from './types';

type PageSegmentationMode = Parameters<Worker['setParameters']>[0]['tessedit_pageseg_mode'];
type OcrPage = Awaited<ReturnType<Worker['recognize']>>['data'];
type OcrBbox = NonNullable<OcrPage['blocks']>[number]['bbox'];

// DP（デュエルポイント）表示エリアの ROI。
// DCモードのデュエルリザルト画面（中央: "DP ▶ 旧 ±変化量 ▶ 新"）と
// ロビー/エリア代表決定戦画面（左中央: "DP ▶ 現在値"）の両方をカバーする広めの帯。
export const DP_ROI: ROI = {
  x: 0.05,
  y: 0.4,
  width: 0.9,
  height: 0.5,
};

const DP_OCR_TARGET_WIDTH = 960;

// フォールバックパス用の数字＋矢印記号ホワイトリスト。
// "DP" ラベルは捨てるが、▶▶ 由来の "))"/">>" は残して矢印アンカーを効かせる。
// "+"/"-" も残し、ホワイトリストパスでも変化量（"+1000" 等）を読んで
// validatedTransition で 旧±変化量==新 を検証できるようにする。
const DP_WHITELIST = '0123456789)>+-';
const DP_DIGIT_WHITELIST = '0123456789';

// 通常の数字グリフは横方向にほぼ重ならない。Tesseract が装飾と数字をまとめて誤分割した場合は
// 隣接グリフが大きく重なることがある（0120.png の "51865" 内の 8/6 は短い方の 67% が重なる）。
// 既存の値あり fixture の最大値は 0%（周辺ノイズ数字を含めても 29%）なので、中間の 50% を使う。
const SUSPICIOUS_DIGIT_OVERLAP_RATIO = 0.5;
// 縮小したロビー画面では、グリフが重ならなくても 5 を 8 と誤読することがある。
// 単語単位の信頼度が低い候補も、数字領域だけを再読して確かめる。
const DP_MIN_WORD_CONFIDENCE = 90;
const FOCUSED_DP_PADDING_RATIO = 0.1;

// DP の妥当範囲。2桁以下のノイズ（"勝利数 2" など）を除外しつつ、
// 大会後半の高 DP（数万）まで拾えるよう上限は広めに取る。
const DP_MIN = 100;
const DP_MAX = 999999;

function isInDpRange(value: number): boolean {
  return Number.isInteger(value) && value >= DP_MIN && value <= DP_MAX;
}

// 画像特徴（OCR 非依存）による「OCR を走らせる価値があるか」の事前ゲート。
// DP_ROI 内の明テキスト密度がこの値未満なら、DP 表示が無い idle/盤面/暗転フレームとみなし
// OCR を 1 パスも走らせず null を返す（本番の waiting-dp ループで毎秒走る無駄を撤廃する）。
//
// 注意: キャプチャされた DP 画面は結果・ロビー・エリア代表決定戦のいずれも画面下部が暗く、
// hasResultScreenBottomDark や VICTORY 画像分類では種別を識別できないことを fixture で実証済み
// （全件 dark=true / 既存分類器は none）。よって種別ルーティングはせず、密度ゲートのみ画像特徴を使う。
// 閾値は値あり fixture の最小密度（≈0.015）の約 1/3。値フレームを絶対に弾かない保守値。
export const DP_MIN_TEXT_DENSITY = 0.005;

export function dpRoiHasText(pixels: ImagePixels): boolean {
  return brightTextDensityInRoi(pixels, DP_ROI) >= DP_MIN_TEXT_DENSITY;
}

// 直近の DP 検出が実行した OCR recognize 回数（プロファイラ／テストで削減を検証する）。
// 密度ゲートで OCR を1パスも走らせなかった場合は 0。
let lastDpOcrPassCount = 0;
export function getLastDpOcrPassCount(): number {
  return lastDpOcrPassCount;
}

// 画像特徴ゲート: DP_ROI に明テキストがほぼ無ければ OCR を一切走らせず null を返す。
// pixels が読めない場合（null）は安全側に倒し、ゲートせず OCR を走らせる（fail open）。
async function shouldSkipDpOcrByImageFeatures(input: ImageLike): Promise<boolean> {
  const pixels = await readImagePixels(input);
  return pixels !== null && !dpRoiHasText(pixels);
}

function recordDpOcrSkip(): null {
  lastDpOcrPassCount = 0;
  recordSample('dp-ocr-passes', 0);
  return null;
}

// OCR がロビー/リザルト画面の千区切りスペースを挿入することがある（例: "1 859"）。
// 「1〜3桁 + (空白 + 3桁)+」の千区切りパターンのみ連結してパース精度を上げる。
// "5735 0"（4桁+1桁）のような桁区切りでない隣接ノイズは連結しない
// （数値の右側にある装飾アイコンを "0" と誤読したものが本来値に合体するのを防ぐ）。
export function collapseDigitSpaces(text: string): string {
  return text.replace(/\d{1,3}(?: +\d{3})+/g, (m) => m.replace(/ +/g, ''));
}

// テキストから DP 妥当範囲（3〜6桁）の整数を出現順に列挙する。
function dpMatches(text: string): number[] {
  return [...text.matchAll(/(?<!\d)(\d{3,6})(?!\d)/g)]
    .map((m) => parseInt(m[1], 10))
    .filter(isInDpRange);
}

function firstDpInRange(text: string): number | null {
  const all = dpMatches(text);
  return all.length > 0 ? all[0] : null;
}

function singleDpInRange(text: string): number | null {
  const all = dpMatches(collapseDigitSpaces(text));
  return all.length === 1 ? all[0] : null;
}

function hasSuspiciousDigitOverlap(symbols: Array<{ bbox: OcrBbox }>): boolean {
  for (let i = 1; i < symbols.length; i += 1) {
    const previous = symbols[i - 1].bbox;
    const current = symbols[i].bbox;
    const overlap = Math.max(0, Math.min(previous.x1, current.x1) - Math.max(previous.x0, current.x0));
    const narrowerWidth = Math.min(previous.x1 - previous.x0, current.x1 - current.x0);
    if (narrowerWidth > 0 && overlap / narrowerWidth >= SUSPICIOUS_DIGIT_OVERLAP_RATIO) {
      return true;
    }
  }
  return false;
}

// 矢印と同じ行にある候補数字のうち、重なりや低信頼度がある単語の bbox を返す。
// 文字列だけでは "51865" が妥当な5桁DPに見えてしまうため、Tesseract のレイアウト情報を
// 誤分割の検出にだけ利用する。通常の候補は null となり、追加 OCR を発生させない。
function suspiciousArrowDpBbox(page: OcrPage, candidate: number, checkConfidence: boolean): OcrBbox | null {
  for (const block of page.blocks ?? []) {
    for (const paragraph of block.paragraphs) {
      for (const line of paragraph.lines) {
        if (dpAfterArrow(collapseDigitSpaces(line.text)) !== candidate) continue;
        for (const word of line.words) {
          if (!/^\d{3,6}$/.test(word.text) || parseInt(word.text, 10) !== candidate) continue;
          if ((checkConfidence && word.confidence < DP_MIN_WORD_CONFIDENCE)
            || hasSuspiciousDigitOverlap(word.symbols)) {
            return word.bbox;
          }
        }
      }
    }
  }
  return null;
}

const TRANSITION_LIKE_PATTERN =
  /^\d{3,6}\s*[+−–—-]\s*\d{1,6}\D{0,8}?\d{3,6}(?!\d)/;

function mergeBboxes(bboxes: OcrBbox[]): OcrBbox {
  return {
    x0: Math.min(...bboxes.map((bbox) => bbox.x0)),
    y0: Math.min(...bboxes.map((bbox) => bbox.y0)),
    x1: Math.max(...bboxes.map((bbox) => bbox.x1)),
    y1: Math.max(...bboxes.map((bbox) => bbox.y1)),
  };
}

// 旧DP・変化量・新DPまで読めているのに算術が一致しない遷移行から、数値部分だけの bbox を返す。
// 0121.png では広い ROI の PSM11 が旧DP 6539 を 6639 と誤読する一方、数値部分だけなら正しく読める。
// DP ロゴ等を再OCR範囲に含めないよう、遷移パターンを構成する最小の連続 word 群を選ぶ。
function mismatchedTransitionBbox(page: OcrPage): OcrBbox | null {
  for (const block of page.blocks ?? []) {
    for (const paragraph of block.paragraphs) {
      for (const line of paragraph.lines) {
        if (validatedTransition(collapseDigitSpaces(line.text)) !== null) continue;

        for (let start = 0; start < line.words.length; start += 1) {
          for (let end = start; end < line.words.length; end += 1) {
            const words = line.words.slice(start, end + 1);
            const text = collapseDigitSpaces(words.map((word) => word.text).join(' '));
            if (TRANSITION_LIKE_PATTERN.test(text)) {
              return mergeBboxes(words.map((word) => word.bbox));
            }
          }
        }
      }
    }
  }
  return null;
}

function paddedBbox(
  bbox: OcrBbox,
  bounds: { left: number; top: number; width: number; height: number },
): { left: number; top: number; width: number; height: number } {
  const padding = Math.max(3, Math.round((bbox.y1 - bbox.y0) * FOCUSED_DP_PADDING_RATIO));
  const rightBound = bounds.left + bounds.width;
  const bottomBound = bounds.top + bounds.height;
  const left = Math.max(bounds.left, bbox.x0 - padding);
  const top = Math.max(bounds.top, bbox.y0 - padding);
  const right = Math.min(rightBound, bbox.x1 + padding);
  const bottom = Math.min(bottomBound, bbox.y1 + padding);
  return { left, top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) };
}

// 矢印（▶ → Tesseract 出力 "))"/">>"。ロビー画面では単一の ")"/">" に劣化することもある）の
// 直後にある妥当整数を返す。最後に出現したものを採用する（リザルト画面では新DPが末尾、
// ロビー画面では矢印が1つ）。矢印と数字の間は同一行の空白のみ許容し（改行を跨がない）、
// 離れた位置のノイズ（ロゴの "2026" 等）や、スコア内訳テーブルで別行の数値が誤読ブラケットと
// 結合する誤検出（")\n200" 等）を拾わないようにする。DP 値は画面上で矢印の右に同一行で並ぶ。
export function dpAfterArrow(text: string): number | null {
  const all = [...text.matchAll(/[)>]+[^\S\r\n]*(\d{3,6})(?!\d)/g)]
    .map((m) => parseInt(m[1], 10))
    .filter(isInDpRange);
  return all.length > 0 ? all[all.length - 1] : null;
}

// リザルト画面の判定: 矢印（▶ → Tesseract 出力 "))" / ">>"）が 2 群以上。
// 旧DP → 新DP の遷移表示があるのはリザルト画面のみ。
export function isDpResultScreenText(text: string): boolean {
  return (text.match(/[)>]{2,}/g) ?? []).length >= 2;
}

// DP 画面の判定: 矢印 "))"/">>" か "DP" ラベル（"D0" 誤読も許容）が存在するか。
export function isDpScreenText(text: string): boolean {
  return /[)>]{2,}/.test(text) || /\bD[P0]\b/i.test(text);
}

// 汎用 DP 抽出。矢印（▶ → "))"/">>"）があれば最後の矢印以降の最初の整数を新DPとして返す。
// 矢印が無い場合は、妥当整数がちょうど 1 つのときのみ採用（複数は曖昧として null）。
export function parseDpFromText(text: string): number | null {
  const collapsed = collapseDigitSpaces(text);
  const afterArrow = dpAfterArrow(collapsed);
  if (afterArrow !== null) return afterArrow;
  const all = dpMatches(collapsed);
  return all.length === 1 ? all[0] : null;
}

// "旧 ± 変化量 … 新" の遷移を矢印に依存せず検出する。旧 ± 変化量 == 新 のときだけ新DPを返す。
// Tesseract が ▶▶ を ")»" 等に化けさせ二重矢印分割（parseDpResultScreen）が壊れても新DPを拾える。
// 変化量と新DPの間は非数字 8 文字までの隙間（" )) " / ")» " 等の矢印ノイズ）を許容する。
// 算術一致を必須にすることで、ロビー/ノイズ画面での誤検出を防ぐ。
export function validatedTransition(text: string): number | null {
  for (const m of text.matchAll(/(\d{3,6})\s*([+−–—-])\s*(\d{1,6})\D{0,8}?(\d{3,6})/g)) {
    const oldDp = parseInt(m[1], 10);
    const delta = parseInt(m[3], 10);
    const newDp = parseInt(m[4], 10);
    const sign = m[2] === '+' ? 1 : -1;
    if (isInDpRange(oldDp) && isInDpRange(newDp) && oldDp + sign * delta === newDp) {
      return newDp;
    }
  }
  return null;
}

// 新DPの余分な1桁が隣接グリフと重なり、削除後に旧±変化量と一致する場合だけ
// 誤分割を修復する。算術だけから値を生成せず、表示された残りの全桁も検証する。
export function validatedOverlappingTransition(
  text: string,
  symbols: Array<{ text: string; bbox: OcrBbox }>,
): number | null {
  const match = [...text.matchAll(/[)>]+[^\S\r\n]*(\d{3,6})(?!\d)/g)].at(-1);
  if (!match || symbols.map((symbol) => symbol.text).join('') !== match[1]) return null;
  const start = match.index + match[0].length - match[1].length;
  for (let i = 0; i < symbols.length; i += 1) {
    const overlaps = (i > 0 && hasSuspiciousDigitOverlap([symbols[i - 1], symbols[i]]))
      || (i + 1 < symbols.length && hasSuspiciousDigitOverlap([symbols[i], symbols[i + 1]]));
    if (!overlaps) continue;
    const corrected = text.slice(0, start + i) + text.slice(start + i + 1);
    const value = validatedTransition(corrected);
    if (value !== null) return value;
  }
  return null;
}

// リザルト画面（0098 系）の解析: "DP ▶ 旧 ±変化量 ▶ 新" から新DPを返す。
// 旧DPと変化量（DP は整数）が両方読めた場合は 旧 ± 変化量 == 新 を検証し、
// フォントによる 1 桁誤読での誤確定を防ぐ:
//   - 新 が読めて一致 → 新 を返す
//   - 新 が読めるが不一致 → null（曖昧フレーム。次フレーム待ち）
// 旧/変化量が読めない場合は「最後の矢印以降の整数」にフォールバックする。
export function parseDpResultScreen(text: string): number | null {
  const collapsed = collapseDigitSpaces(text);
  const lastArrow = collapsed.match(/^([\s\S]*)[)>]{2,}([\s\S]*?)$/);
  if (!lastArrow) return null;
  const [, left, right] = lastArrow;
  const newDp = firstDpInRange(right);

  // 旧DP ± 変化量（"-" は em/en ダッシュ等の誤読も許容。範囲指定回避で末尾に置く）。
  const deltaMatch = left.match(/(?<!\d)(\d{3,6})\s*([+−–—-])\s*(\d{1,6})(?!\d)/);
  if (deltaMatch) {
    const oldDp = parseInt(deltaMatch[1], 10);
    const delta = parseInt(deltaMatch[3], 10);
    const sign = deltaMatch[2] === '+' ? 1 : -1;
    const computed = oldDp + sign * delta;
    if (isInDpRange(oldDp) && isInDpRange(computed)) {
      return newDp !== null && newDp === computed ? newDp : null;
    }
  }
  return newDp;
}

// ロビー/エリア代表決定戦画面（0099 系）の解析: "DP ▶ 現在値" から DP を返す。
// 矢印アンカー → "DP" キーワードアンカー → 単一整数 の順に試す。
export function parseDpLobbyScreen(text: string): number | null {
  const collapsed = collapseDigitSpaces(text);
  const afterArrow = dpAfterArrow(collapsed);
  if (afterArrow !== null) return afterArrow;
  const kw = collapsed.match(/D[P0][)>:\s]*([\s\S]*)$/i);
  if (kw) {
    const v = firstDpInRange(kw[1]);
    if (v !== null) return v;
  }
  const all = dpMatches(collapsed);
  return all.length === 1 ? all[0] : null;
}

export async function createDpOcrWorker(): Promise<Worker> {
  const { createWorker } = await import('tesseract.js');
  return createWorker('eng');
}

// DP OCR の3パスを「PSM11 先頭の早期 exit ラダー」で実行する。
//
// 背景: 旧実装は PSM6 → PSM11 → PSM11+whitelist の順で、ロビー/エリア代表決定戦画面（QUALIFIERS）
// は PSM6 が末尾桁を誤読/矢印を読めず、必ず2パス目（PSM11）まで走っていた。実測（fixture 0098-0114）で
// 値ありフレームは全件「PSM11 単独」で正しく解決できる（VICTORY 系は confirmedDp、QUALIFIERS 系は
// dpAfterArrow）ことを確認したため、PSM11 を先頭に置いて常用ケースを 1 パスに短縮する。
// PSM6 / PSM11+whitelist は未知画面用のフォールバックとして温存し（3パスの集合は不変）、精度は落とさない。
// 結果画面（VICTORY/LOSE）では遷移アニメ途中に旧DPの裸矢印を確定しないよう、従来どおり arrow 抑制する。
async function runDpOcr(
  worker: Worker,
  ocrInput: ImageLike,
  recognizeOpts: { rectangle?: { left: number; top: number; width: number; height: number } } | undefined,
): Promise<number | null> {
  const recognize = (
    w: Worker,
    opts = recognizeOpts,
    output?: Parameters<Worker['recognize']>[2],
  ) => w.recognize(ocrInput, opts, output);

  let passes = 0;
  const runPass = async (
    psm: PageSegmentationMode,
    whitelist: string,
    opts = recognizeOpts,
    includeBlocks = false,
  ): Promise<OcrPage> => {
    await worker.setParameters({ tessedit_pageseg_mode: psm, tessedit_char_whitelist: whitelist });
    passes += 1;
    const { data } = await recognize(worker, opts, includeBlocks ? { blocks: true } : undefined);
    return data;
  };
  const finish = (value: number | null): number | null => {
    lastDpOcrPassCount = passes;
    recordSample('dp-ocr-passes', passes);
    return value;
  };

  // 各パスから「確定 DP（validatedTransition → 二重矢印リザルト解析）」を試みる。
  // どちらも矢印アンカー付き・算術検証済みなので、盤面 ATK 値などの裸整数を拾わない。
  const confirmedDp = (text: string): number | null => {
    const v = validatedTransition(collapseDigitSpaces(text));
    if (v !== null) return v;
    return isDpResultScreenText(text) ? parseDpResultScreen(text) : null;
  };

  // パスA（先頭）: PSM 11 — 結果画面の遷移（confirmedDp）もロビーの単一矢印（dpAfterArrow）も
  // 単独で読める常用パス。値ありフレームはここで確定し 1 パスで終わる。
  const tA = await runPass('11' as PageSegmentationMode, '', recognizeOpts, true);

  // スコア内訳の LEVEL & EXP は DP 表示と別の画面。行の装飾を矢印と誤読しても
  // 勝利スコアや召喚回数を DP として確定しない。数字専用の後続パスではこの識別子が消える。
  const isScoreDetails = (text: string): boolean => /\bLEVEL\s*&\s*EXP\b/i.test(text);
  if (isScoreDetails(tA.text)) return finish(null);

  // 重なりや低信頼度がある場合だけ、候補 bbox を少し広げた数字専用 OCR で再確認する。
  // 高信頼度で重なりのない通常フレームは PSM11 の1パスで確定する。
  const verifySuspiciousCandidate = async (
    candidate: number,
    checkConfidence = false,
  ): Promise<number | null | undefined> => {
    const bbox = suspiciousArrowDpBbox(tA, candidate, checkConfidence);
    if (!bbox) return undefined;

    const sourceBounds = recognizeOpts?.rectangle ?? (
      typeof ocrInput === 'object' && ocrInput !== null && 'width' in ocrInput && 'height' in ocrInput
        ? { left: 0, top: 0, width: Number(ocrInput.width), height: Number(ocrInput.height) }
        : { left: 0, top: 0, width: bbox.x1, height: bbox.y1 }
    );
    const focusedRect = paddedBbox(bbox, sourceBounds);
    const focused = await runPass(
      '7' as PageSegmentationMode,
      DP_DIGIT_WHITELIST,
      { rectangle: focusedRect },
    );
    return singleDpInRange(focused.text);
  };

  // 旧DP ± 変化量と一致した新DPは、文字の重なりがあっても確定する。
  // 数字だけを再読すると先頭桁が欠けることがある（0131.png: 16815 → 6815）。
  const transition = validatedTransition(collapseDigitSpaces(tA.text));
  if (transition !== null) return finish(transition);

  const cA = isDpResultScreenText(tA.text) ? parseDpResultScreen(tA.text) : null;
  if (cA !== null) {
    const verified = await verifySuspiciousCandidate(cA);
    if (verified !== null && verified !== undefined) return finish(verified);
    if (verified === undefined) return finish(cA);
  }
  if (cA === null) {
    for (const block of tA.blocks ?? []) {
      for (const paragraph of block.paragraphs) {
        for (const line of paragraph.lines) {
          for (const word of line.words) {
            const repaired = validatedOverlappingTransition(line.text, word.symbols);
            if (repaired !== null) return finish(repaired);
          }
        }
      }
    }
  }
  // 結果画面（VICTORY/LOSE）判定。結果画面では旧DP単独の矢印値を確定しない（遷移アニメ途中の
  // 誤確定防止）。ロビー画面は現在DPの単独表示が正なので矢印アンカー値を採用する。
  let isResultScreen = hasResultScreenText(tA.text);
  if (isResultScreen && cA === null) {
    const bbox = mismatchedTransitionBbox(tA);
    if (bbox) {
      const sourceBounds = recognizeOpts?.rectangle ?? (
        typeof ocrInput === 'object' && ocrInput !== null && 'width' in ocrInput && 'height' in ocrInput
          ? { left: 0, top: 0, width: Number(ocrInput.width), height: Number(ocrInput.height) }
          : { left: 0, top: 0, width: bbox.x1, height: bbox.y1 }
      );
      const focused = await runPass(
        '7' as PageSegmentationMode,
        DP_WHITELIST,
        { rectangle: paddedBbox(bbox, sourceBounds) },
      );
      const verified = confirmedDp(focused.text);
      if (verified !== null) return finish(verified);
    }
  }
  if (!isResultScreen) {
    const aA = dpAfterArrow(collapseDigitSpaces(tA.text));
    if (aA !== null) {
      const verified = await verifySuspiciousCandidate(aA, true);
      if (verified !== null && verified !== undefined) return finish(verified);
      if (verified === undefined) return finish(aA);
    }
  }

  // パスB（フォールバック）: PSM 6 — 大フォントのリザルト画面で PSM11 が取りこぼした遷移を救済。
  const tB = await runPass('6' as PageSegmentationMode, '');
  if (isScoreDetails(tB.text)) return finish(null);
  const cB = confirmedDp(tB.text);
  if (cB !== null) return finish(cB);
  isResultScreen = isResultScreen || hasResultScreenText(tB.text);

  // パスC（フォールバック）: 数字＋矢印記号ホワイトリスト + PSM 11 の最終手段。
  // 小フォントの数字認識を安定させる（"DP" は消えるが矢印・符号アンカーは残す）。
  const tC = await runPass('11' as PageSegmentationMode, DP_WHITELIST);
  const vC = validatedTransition(collapseDigitSpaces(tC.text));
  if (vC !== null) return finish(vC);
  if (!isResultScreen) {
    const aC = dpAfterArrow(collapseDigitSpaces(tC.text));
    if (aC !== null) return finish(aC);
    const aB = dpAfterArrow(collapseDigitSpaces(tB.text));
    if (aB !== null) return finish(aB);
  }

  return finish(null);
}

export async function detectDpFromImageLike(
  worker: Worker,
  input: ImageLike,
  imageWidth: number,
  imageHeight: number,
): Promise<number | null> {
  if (await shouldSkipDpOcrByImageFeatures(input)) return recordDpOcrSkip();
  const rect = roiToRectangle(DP_ROI, imageWidth, imageHeight);
  const built = buildOcrInput(
    input as unknown as Parameters<typeof buildOcrInput>[0],
    rect,
    null,
    DP_OCR_TARGET_WIDTH,
  );
  const { input: ocrInput, rectangle } = built.ocrInput;
  return runDpOcr(worker, ocrInput, rectangle ? { rectangle } : undefined);
}

export async function detectDpFromScreen(
  worker: Worker,
  canvas: HTMLCanvasElement,
  reusableCanvasRef?: { current: HTMLCanvasElement | null },
): Promise<number | null> {
  if (await shouldSkipDpOcrByImageFeatures(canvas as unknown as ImageLike)) return recordDpOcrSkip();
  const rect = roiToRectangle(DP_ROI, canvas.width, canvas.height);
  const built = buildOcrInput(
    canvas as unknown as Parameters<typeof buildOcrInput>[0],
    rect,
    reusableCanvasRef?.current ?? null,
    DP_OCR_TARGET_WIDTH,
  );
  if (reusableCanvasRef) {
    reusableCanvasRef.current = built.reusableCanvas;
  }
  const { input: ocrInput, rectangle } = built.ocrInput;
  return runDpOcr(worker, ocrInput, rectangle ? { rectangle } : undefined);
}
