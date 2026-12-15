const SAMPLE_STEP = 8;

export const POST_DUEL_BRIGHTNESS_THRESHOLD = 0.15;

/** 0..1 のスケールでキャンバス全体の平均輝度を返す */
export function sampleScreenBrightness(
  canvas: HTMLCanvasElement,
  step = SAMPLE_STEP,
): number {
  const ctx = canvas.getContext('2d');
  if (!ctx) return 1.0;
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  let sum = 0;
  let count = 0;
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const i = (y * width + x) * 4;
      sum += (data[i] + data[i + 1] + data[i + 2]) / 3;
      count++;
    }
  }
  return count > 0 ? sum / count / 255 : 1.0;
}

/** 画面が「デュエル後の暗い状態（暗転 or リザルト/ロビー画面）」かどうかを返す */
export function isPostDuelDark(canvas: HTMLCanvasElement): boolean {
  return sampleScreenBrightness(canvas) < POST_DUEL_BRIGHTNESS_THRESHOLD;
}

type PixelMatch = (r: number, g: number, b: number) => boolean;

function coverage(
  image: ImageData,
  matches: PixelMatch,
  step: number,
  left = 0,
  top = 0,
  right = image.width,
  bottom = image.height,
): number {
  let hits = 0;
  let samples = 0;
  for (let y = top; y < bottom; y += step) {
    for (let x = left; x < right; x += step) {
      const i = (y * image.width + x) * 4;
      if (matches(image.data[i], image.data[i + 1], image.data[i + 2])) hits++;
      samples++;
    }
  }
  return samples ? hits / samples : 0;
}

// レート戦・DC 共通のロビー配置。右下の黄色い DUEL ボタンだけでは
// 他画面のボタンも拾うため、右上の黒いメニュー欄も確認する。
export function isDuelLobby(canvas: HTMLCanvasElement): boolean {
  const { width, height } = canvas;
  const ctx = canvas.getContext('2d');
  if (!ctx || width < 100 || height < 100) return false;

  const button = ctx.getImageData(width * 0.65, height * 0.78, width * 0.22, height * 0.07);
  const yellow = coverage(
    button,
    (r, g, b) => r > 135 && g > 135 && b < 105 && Math.abs(r - g) < 70,
    3,
  );
  if (yellow < 0.45) return false;

  // 縮小時にメニューの区切り線だけをサンプリングしないよう、解像度に合わせて間引く。
  const menu = ctx.getImageData(width * 0.65, height * 0.18, width * 0.22, height * 0.17);
  const step = Math.max(1, Math.floor(height / 200));
  return coverage(menu, (r, g, b) => Math.max(r, g, b) < 45, step) >= 0.7;
}

// デュエルリザルトではスコア欄と報酬欄の黒い見出しが横に並び、
// 左の見出しの下に水色のスコアアイコンがある。メイトや報酬の内容には依存しない。
export function isDuelResultScreen(canvas: HTMLCanvasElement): boolean {
  const { width, height } = canvas;
  const ctx = canvas.getContext('2d');
  if (!ctx || width < 100 || height < 100) return false;

  // ウィンドウ枠の有無で見出しの高さが変わるため、上部の小領域だけを読み出して探す。
  const left = Math.floor(width * 0.25);
  const top = Math.floor(height * 0.15);
  const image = ctx.getImageData(left, top, Math.ceil(width * 0.43), Math.ceil(height * 0.24));
  const step = Math.max(1, Math.floor(height / 200));

  function fraction(x1: number, x2: number, y1: number, y2: number, matches: PixelMatch) {
    return coverage(
      image,
      matches,
      step,
      Math.floor(x1 * width) - left,
      Math.floor(y1 * height) - top,
      Math.ceil(x2 * width) - left,
      Math.ceil(y2 * height) - top,
    );
  }

  const black = (r: number, g: number, b: number) => Math.max(r, g, b) < 25;
  const cyan = (r: number, g: number, b: number) => g > 130 && b > 155 && b - r > 40;
  for (const y of [0.225, 0.21, 0.195, 0.18]) {
    if (
      fraction(0.27, 0.36, y - 0.012, y + 0.012, black) >= 0.85 &&
      fraction(0.53, 0.66, y - 0.012, y + 0.012, black) >= 0.85 &&
      fraction(0.33, 0.38, y + 0.07, y + 0.14, cyan) >= 0.25
    ) return true;
  }
  return false;
}
