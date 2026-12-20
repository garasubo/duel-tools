import { closeSync, existsSync, openSync, readFileSync, readSync } from 'fs';
import path from 'path';
import type { Worker } from 'tesseract.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  classifyResultScreenByImageFeatures,
  createOcrWorker,
  detectWithOcrWorker,
  hasResultScreenBottomDark,
  parseDetectionResult,
  readImagePixels,
  roiToRectangle,
} from './ocrDetect';
import { DEFAULT_RESULT_ROI } from './types';

const FIXTURES = path.resolve(import.meta.dirname, 'fixtures');
const FIXTURES_CSV = path.resolve(import.meta.dirname, 'fixtures.csv');
const SKIP_DVC_TESTS = process.env.SKIP_DVC_TESTS === 'true';
const dvcTest = it.skipIf(SKIP_DVC_TESTS);

interface OcrFixtureRow {
  filename: string;
  ocrExpected: 'win' | 'loss' | null;
}

function loadOcrFixtures(): OcrFixtureRow[] {
  if (!existsSync(FIXTURES_CSV) || !existsSync(FIXTURES)) return [];
  const content = readFileSync(FIXTURES_CSV, 'utf-8');
  return content
    .split('\n')
    .slice(1)
    .filter((line) => line.trim())
    .flatMap((line) => {
      const parts = line.split(',');
      const filename = parts[0];
      const ocrExpectedStr = parts[2];
      if (!ocrExpectedStr) return [];
      const filepath = path.join(FIXTURES, filename);
      if (!existsSync(filepath)) return [];
      const ocrExpected = ocrExpectedStr === 'none' ? null : (ocrExpectedStr as 'win' | 'loss');
      return [{ filename, ocrExpected }];
    });
}

// PNG ファイルヘッダー（先頭 24 バイト）から幅・高さを読む。
// PNG IHDR チャンク: bytes 16-19 = width (BE uint32), 20-23 = height (BE uint32)
function readPngDimensions(filepath: string): { width: number; height: number } {
  const buf = Buffer.alloc(24);
  const fd = openSync(filepath, 'r');
  readSync(fd, buf, 0, 24, 0);
  closeSync(fd);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

// ---------------------------------------------------------------------------
// parseDetectionResult
// ---------------------------------------------------------------------------

describe('parseDetectionResult', () => {
  it('VICTORY を含むテキストは win を返す', () => {
    expect(parseDetectionResult('VICTORY', 90)).toEqual({ result: 'win', confidence: 90 });
    expect(parseDetectionResult('  VICTORY  ', 80)).toEqual({ result: 'win', confidence: 80 });
  });

  it('小文字・混在の victory も win を返す', () => {
    expect(parseDetectionResult('victory', 75)).toEqual({ result: 'win', confidence: 75 });
    expect(parseDetectionResult('Victory!', 60)).toEqual({ result: 'win', confidence: 60 });
  });

  it('LOSE を含むテキストは loss を返す', () => {
    expect(parseDetectionResult('LOSE', 85)).toEqual({ result: 'loss', confidence: 85 });
    expect(parseDetectionResult('o LOSE /', 60)).toEqual({ result: 'loss', confidence: 60 });
  });

  it('LOSER のように LOSE を部分文字列として含む場合も loss を返す（仕様）', () => {
    expect(parseDetectionResult('LOSER', 60)).toEqual({ result: 'loss', confidence: 60 });
  });

  it('VICTORY と LOSE を両方含む場合は VICTORY 優先で win を返す', () => {
    expect(parseDetectionResult('VICTORY LOSE', 70)).toEqual({ result: 'win', confidence: 70 });
  });

  it('VICTORY と LOSE を含まないテキストは null を返す', () => {
    expect(parseDetectionResult('DRAW', 70)).toBeNull();
    expect(parseDetectionResult('', 0)).toBeNull();
    expect(parseDetectionResult('12345', 50)).toBeNull();
    expect(parseDetectionResult('!@#$%', 50)).toBeNull();
  });

  it('信頼度が閾値未満の場合は勝敗候補にしない', () => {
    expect(parseDetectionResult('VICTORY', 59)).toBeNull();
    expect(parseDetectionResult('VICTORY', 60)).toEqual({ result: 'win', confidence: 60 });
    expect(parseDetectionResult('LOSE', 59)).toBeNull();
    expect(parseDetectionResult('LOSE', 60)).toEqual({ result: 'loss', confidence: 60 });
  });
});

// ---------------------------------------------------------------------------
// roiToRectangle
// ---------------------------------------------------------------------------

describe('roiToRectangle', () => {
  it('1600×900 で正規化 ROI をピクセル座標に変換する', () => {
    const rect = roiToRectangle(DEFAULT_RESULT_ROI, 1600, 900);
    expect(rect.left).toBe(200);   // 0.125 * 1600
    expect(rect.top).toBe(270);    // 0.30  * 900
    expect(rect.width).toBe(1200); // 0.75  * 1600
    expect(rect.height).toBe(288); // 0.32  * 900
  });

  it('1920×1080（Full HD）で変換する', () => {
    const rect = roiToRectangle(DEFAULT_RESULT_ROI, 1920, 1080);
    expect(rect.left).toBe(240);   // 0.125 * 1920
    expect(rect.top).toBe(324);    // 0.30  * 1080
    expect(rect.width).toBe(1440); // 0.75  * 1920
    expect(rect.height).toBe(345); // floor(0.32 * 1080) = floor(345.6)
  });

  it('2560×1440（QHD）で変換する', () => {
    const rect = roiToRectangle(DEFAULT_RESULT_ROI, 2560, 1440);
    expect(rect.left).toBe(320);   // 0.125 * 2560
    expect(rect.top).toBe(432);    // 0.30  * 1440
    expect(rect.width).toBe(1920); // 0.75  * 2560
    expect(rect.height).toBe(460); // floor(0.32 * 1440) = floor(460.8)
  });

  it('3840×2160（4K）で変換する', () => {
    const rect = roiToRectangle(DEFAULT_RESULT_ROI, 3840, 2160);
    expect(rect.left).toBe(480);   // 0.125 * 3840
    expect(rect.top).toBe(648);    // 0.30  * 2160
    expect(rect.width).toBe(2880); // 0.75  * 3840
    expect(rect.height).toBe(691); // floor(0.32 * 2160) = floor(691.2)
  });

  it('端数が出る解像度でも Math.floor で切り捨てられる', () => {
    const rect = roiToRectangle(DEFAULT_RESULT_ROI, 1601, 901);
    expect(rect.left).toBe(200); // floor(0.125 * 1601) = floor(200.125)
    expect(rect.top).toBe(270);  // floor(0.30  * 901)  = floor(270.3)
  });
});

// ---------------------------------------------------------------------------
// classifyResultScreenByImageFeatures
// ---------------------------------------------------------------------------

describe('classifyResultScreenByImageFeatures', () => {
  dvcTest('結果画面は OCR 前に画像特徴量で分類できる', async () => {
    await expect(
      classifyResultScreenByImageFeatures(path.join(FIXTURES, '0007.png')),
    ).resolves.toEqual({
      kind: 'result',
      result: { result: 'win', confidence: 92 },
    });

    await expect(
      classifyResultScreenByImageFeatures(path.join(FIXTURES, '0038.png')),
    ).resolves.toEqual({
      kind: 'result',
      result: { result: 'loss', confidence: 92 },
    });
  });

  dvcTest('下部が明るい本物 VICTORY は信頼度を一段下げて win にする（2 フレーム連続要求）', async () => {
    // 下部オーバーレイが暗くない VICTORY（画面全体が明るい演出フラッシュと同じ下部輝度）は
    // 信頼度 88（getRequiredConsecutive=2）で確定する。1 フレーム即確定にしないことで、
    // 一瞬の白フラッシュが VICTORY 形状に合致しても誤確定しにくくする。
    for (const fixture of ['0025.png', '0062.png', '0096.png']) {
      await expect(
        classifyResultScreenByImageFeatures(path.join(FIXTURES, fixture)),
      ).resolves.toEqual({
        kind: 'result',
        result: { result: 'win', confidence: 88 },
      });
    }
  });

  dvcTest('明らかに結果画面ではない画像は OCR 前に none に分類する', async () => {
    await expect(
      classifyResultScreenByImageFeatures(path.join(FIXTURES, '0017.png')),
    ).resolves.toEqual({ kind: 'none' });
  });

  dvcTest('明るい背景で膨張した LOSE（救済パス）は信頼度を一段下げて loss にする', async () => {
    // 救済パスで確定する loss は信頼度 88（getRequiredConsecutive=2）で、1 フレーム即確定にしない。
    await expect(
      classifyResultScreenByImageFeatures(path.join(FIXTURES, '0085.png')),
    ).resolves.toEqual({
      kind: 'result',
      result: { result: 'loss', confidence: 88 },
    });
  });

  dvcTest('LOSE グリフ核が太く拡散したフレーム（0086）は loss として確定しない', async () => {
    const result = await classifyResultScreenByImageFeatures(path.join(FIXTURES, '0086.png'));
    expect(result.kind).not.toBe('result');
  });

  dvcTest('RESOLVE 演出は VICTORY として画像特徴量で確定しない', async () => {
    await expect(
      classifyResultScreenByImageFeatures(path.join(FIXTURES, '0049.png')),
    ).resolves.toEqual({ kind: 'possible' });
  });

  dvcTest('DIRECT ATTACK 演出は VICTORY として画像特徴量で確定しない', async () => {
    await expect(
      classifyResultScreenByImageFeatures(path.join(FIXTURES, '0119.png')),
    ).resolves.toEqual({ kind: 'none' });
  });

  dvcTest('爆発エフェクトは下部領域が明るいため none に分類する', async () => {
    await expect(
      classifyResultScreenByImageFeatures(path.join(FIXTURES, '0050.png')),
    ).resolves.toEqual({ kind: 'none' });
  });

  dvcTest('CHAiN アニメーションは下部領域が明るいため none に分類する', async () => {
    await expect(
      classifyResultScreenByImageFeatures(path.join(FIXTURES, '0053.png')),
    ).resolves.toEqual({ kind: 'none' });
  });

  it('画像特徴量を読めない入力は従来 OCR にフォールバックできる', async () => {
    await expect(
      classifyResultScreenByImageFeatures('missing-or-non-png-image.png'),
    ).resolves.toEqual({ kind: 'possible' });
  });
});

// ---------------------------------------------------------------------------
// hasResultScreenBottomDark
// ---------------------------------------------------------------------------

describe.skipIf(SKIP_DVC_TESTS)('hasResultScreenBottomDark', () => {
  it('VICTORY 確定画面は下部領域が暗い（オーバーレイあり）', async () => {
    const pixels = await readImagePixels(path.join(FIXTURES, '0007.png'));
    expect(pixels).not.toBeNull();
    expect(hasResultScreenBottomDark(pixels!)).toBe(true);
  });

  it('LOSE 確定画面は下部領域が暗い（オーバーレイあり）', async () => {
    const pixels = await readImagePixels(path.join(FIXTURES, '0038.png'));
    expect(pixels).not.toBeNull();
    expect(hasResultScreenBottomDark(pixels!)).toBe(true);
  });

  it('爆発エフェクトフレームは下部領域が明るい', async () => {
    const pixels = await readImagePixels(path.join(FIXTURES, '0050.png'));
    expect(pixels).not.toBeNull();
    expect(hasResultScreenBottomDark(pixels!)).toBe(false);
  });

  it('CHAIN アニメーションフレームは下部領域が明るい', async () => {
    const pixels = await readImagePixels(path.join(FIXTURES, '0053.png'));
    expect(pixels).not.toBeNull();
    expect(hasResultScreenBottomDark(pixels!)).toBe(false);
  });

  it('ゲームプレイ中の誤検知フレームは下部領域が明るい', async () => {
    const pixels = await readImagePixels(path.join(FIXTURES, '0056.png'));
    expect(pixels).not.toBeNull();
    expect(hasResultScreenBottomDark(pixels!)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// fixture 画像による統合テスト
// fixtures/ ディレクトリの PNG を命名規則で自動分類して実行する。
// ディレクトリが存在しない、またはファイルがなければテストは生成されない。
// ---------------------------------------------------------------------------

// fixtures.csv と fixtures/ が存在する場合のみ describe ブロックを生成する。
const ocrFixtures = loadOcrFixtures();

if (ocrFixtures.length > 0) {
  describe.skipIf(SKIP_DVC_TESTS)('fixture image classification', () => {
    let worker: Worker;

    beforeAll(async () => {
      worker = await createOcrWorker();
    }, 30000);

    afterAll(async () => {
      await worker.terminate();
    });

    for (const { filename, ocrExpected } of ocrFixtures) {
      const filepath = path.join(FIXTURES, filename);
      it(
        `${filename} → ${ocrExpected ?? 'null'} と認識する`,
        async () => {
          const { width, height } = readPngDimensions(filepath);
          const result = await detectWithOcrWorker(worker, filepath, width, height);
          if (ocrExpected === null) {
            expect(result).toBeNull();
          } else {
            expect(result?.result).toBe(ocrExpected);
          }
        },
        30000,
      );
    }
  });
}
