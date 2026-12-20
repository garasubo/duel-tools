import { describe, it, expect } from "vitest";
import { computeScoreDeltas } from "./scoreDelta";
import type { BattleRecord } from "../types";

function makeRecord(overrides: Partial<BattleRecord>): BattleRecord {
  return {
    id: "rec",
    createdAt: "2026-03-28T10:00:00.000Z",
    ownDeckId: "own-1",
    opponentDeckId: "opp-1",
    result: "win",
    coinToss: "heads",
    turnOrder: "first",
    reasonTags: [],
    memo: "",
    ...overrides,
  };
}

describe("computeScoreDeltas", () => {
  it("同モードの直前レコードとの差分を返す", () => {
    const records = [
      makeRecord({
        id: "a",
        createdAt: "2026-03-28T10:00:00.000Z",
        battleMode: "duelists-cup",
        score: 50000,
      }),
      makeRecord({
        id: "b",
        createdAt: "2026-03-28T11:00:00.000Z",
        battleMode: "duelists-cup",
        score: 50300,
      }),
      makeRecord({
        id: "c",
        createdAt: "2026-03-28T12:00:00.000Z",
        battleMode: "duelists-cup",
        score: 50100,
      }),
    ];
    const deltas = computeScoreDeltas(records);
    expect(deltas.get("a")).toBeUndefined();
    expect(deltas.get("b")).toBe(300);
    expect(deltas.get("c")).toBe(-200);
  });

  it("作成日時順が入れ替わっていても時系列で計算する", () => {
    const records = [
      makeRecord({
        id: "c",
        createdAt: "2026-03-28T12:00:00.000Z",
        battleMode: "rated",
        score: 1550,
      }),
      makeRecord({
        id: "a",
        createdAt: "2026-03-28T10:00:00.000Z",
        battleMode: "rated",
        score: 1500,
      }),
      makeRecord({
        id: "b",
        createdAt: "2026-03-28T11:00:00.000Z",
        battleMode: "rated",
        score: 1530,
      }),
    ];
    const deltas = computeScoreDeltas(records);
    expect(deltas.get("a")).toBeUndefined();
    expect(deltas.get("b")).toBe(30);
    expect(deltas.get("c")).toBe(20);
  });

  it("モードごとに独立して差分を計算する", () => {
    const records = [
      makeRecord({
        id: "a",
        createdAt: "2026-03-28T10:00:00.000Z",
        battleMode: "duelists-cup",
        score: 50000,
      }),
      makeRecord({
        id: "b",
        createdAt: "2026-03-28T11:00:00.000Z",
        battleMode: "rated",
        score: 1500,
      }),
      makeRecord({
        id: "c",
        createdAt: "2026-03-28T12:00:00.000Z",
        battleMode: "duelists-cup",
        score: 50500,
      }),
      makeRecord({
        id: "d",
        createdAt: "2026-03-28T13:00:00.000Z",
        battleMode: "rated",
        score: 1480,
      }),
    ];
    const deltas = computeScoreDeltas(records);
    expect(deltas.get("a")).toBeUndefined();
    expect(deltas.get("b")).toBeUndefined();
    expect(deltas.get("c")).toBe(500);
    expect(deltas.get("d")).toBe(-20);
  });

  it("スコア・モード未設定のレコードは差分を持たない", () => {
    const records = [
      makeRecord({
        id: "a",
        createdAt: "2026-03-28T10:00:00.000Z",
        battleMode: "duelists-cup",
        score: 50000,
      }),
      makeRecord({
        id: "b",
        createdAt: "2026-03-28T11:00:00.000Z",
        battleMode: undefined,
        score: undefined,
      }),
      makeRecord({
        id: "c",
        createdAt: "2026-03-28T12:00:00.000Z",
        battleMode: "duelists-cup",
        score: 50200,
      }),
    ];
    const deltas = computeScoreDeltas(records);
    expect(deltas.has("b")).toBe(false);
    // b を飛ばして a との差分になる
    expect(deltas.get("c")).toBe(200);
  });
});
