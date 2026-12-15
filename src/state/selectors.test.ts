import { describe, expect, it } from "vitest";
import type { AppStorage, BattleRecord } from "../types";
import { selectOpponentDecksByUsage } from "./selectors";

function record(id: string, opponentDeckId: string): BattleRecord {
  return {
    id,
    createdAt: "2026-01-01T00:00:00.000Z",
    ownDeckId: "own-1",
    opponentDeckId,
    result: "win",
    coinToss: "heads",
    turnOrder: "first",
    reasonTags: [],
    memo: "",
  } as BattleRecord;
}

function state(records: BattleRecord[]): AppStorage {
  return {
    records,
    ownDecks: [{ id: "own-1", name: "自分" }],
    opponentDecks: [
      { id: "a", name: "A" },
      { id: "b", name: "B" },
      { id: "c", name: "C" },
      { id: "d", name: "D" },
    ],
    knownTags: [],
    overlayStats: [],
    panelDateFilter: "all",
    panelIncludeGrantedFirst: true,
  } as unknown as AppStorage;
}

describe("selectOpponentDecksByUsage", () => {
  it("使用回数が多い順に並べ、同数は登録順を維持する", () => {
    const s = state([
      record("1", "c"),
      record("2", "c"),
      record("3", "b"),
      record("4", "d"),
      record("5", ""),
    ]);
    expect(selectOpponentDecksByUsage(s).map((d) => d.id)).toEqual([
      "c",
      "b",
      "d",
      "a",
    ]);
  });

  it("同じ state には同じ配列参照を返す", () => {
    const s = state([record("1", "b")]);
    expect(selectOpponentDecksByUsage(s)).toBe(selectOpponentDecksByUsage(s));
  });
});
