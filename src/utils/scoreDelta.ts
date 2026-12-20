import type { BattleRecord } from "../types";

/**
 * 各レコードについて、同じ対戦モードの直前のレコードからのスコア
 * （デュエリストカップの DP / レート戦のレート）変化量を算出する。
 *
 * createdAt 昇順で走査し、同じ battleMode で直前に確定したスコアとの差分を
 * レコード ID をキーにした Map で返す。直前の同モードレコードが無い、
 * もしくはスコア／モードが未設定のレコードは結果に含めない。
 *
 * フィルタで絞り込んだ部分集合ではなく全レコードを渡すこと。変化量は
 * 「その対戦で実際に動いた量」なので、間引かれた集合から計算すると
 * 複数戦ぶんの差分になってしまう。
 */
export function computeScoreDeltas(
  records: BattleRecord[],
): Map<string, number> {
  const ascending = [...records].sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt),
  );
  const lastScoreByMode = new Map<string, number>();
  const deltas = new Map<string, number>();

  for (const r of ascending) {
    if (r.battleMode === undefined || r.score === undefined) continue;
    const prev = lastScoreByMode.get(r.battleMode);
    if (prev !== undefined) {
      deltas.set(r.id, r.score - prev);
    }
    lastScoreByMode.set(r.battleMode, r.score);
  }

  return deltas;
}
