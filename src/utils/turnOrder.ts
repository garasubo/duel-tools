import type { CoinToss, TurnOrder } from "../types";

export const turnOrderLabel: Record<TurnOrder, string> = {
  first: "先攻",
  second: "後攻",
};

export const coinTossLabel: Record<CoinToss, string> = {
  heads: "表",
  tails: "裏",
};

export const coinTossFromLabel: Record<string, CoinToss> = {
  表: "heads",
  裏: "tails",
};

// 旧形式の手番ラベル。「ゆずられ先攻」は旧形式の値 third に対応する。
export const legacyTurnOrderFromLabel: Record<string, string> = {
  先攻: "first",
  後攻: "second",
  ゆずられ先攻: "third",
};

export interface TurnAndCoin {
  turnOrder: TurnOrder;
  coinToss: CoinToss;
}

const COIN_TOSSES: readonly unknown[] = ["heads", "tails"];

// 手番とコインの値を新形式に揃える。旧形式（turnOrder が first/second/third で coinToss なし）も受け付ける。
// - 旧 first → 表・先攻、旧 second → 裏・後攻、旧 third（ゆずられ先攻）→ 裏・先攻
// - turnOrder が first/second で coinToss が有効ならそのまま使う
// - 解釈できない値は null
export function normalizeTurnAndCoin(turnOrder: unknown, coinToss: unknown): TurnAndCoin | null {
  if (turnOrder === "third") return { turnOrder: "first", coinToss: "tails" };
  if (turnOrder !== "first" && turnOrder !== "second") return null;
  if (COIN_TOSSES.includes(coinToss)) {
    return { turnOrder, coinToss: coinToss as CoinToss };
  }
  return { turnOrder, coinToss: turnOrder === "first" ? "heads" : "tails" };
}
