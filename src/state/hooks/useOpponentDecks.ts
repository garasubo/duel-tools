import { useSyncExternalStore } from "react";
import { useBattlesStore } from "../BattlesProvider";
import {
  selectOpponentDecksByUsage,
  selectUsedOpponentDeckIds,
} from "../selectors";

export function useOpponentDecks() {
  const store = useBattlesStore();
  const get = () => store.getState().opponentDecks;
  const items = useSyncExternalStore(store.subscribe, get, get);
  return {
    items,
    add: store.addOpponentDeck,
    update: store.updateOpponentDeck,
    remove: store.deleteOpponentDeck,
  };
}

export function useUsedOpponentDeckIds() {
  const store = useBattlesStore();
  const get = () => selectUsedOpponentDeckIds(store.getState());
  return useSyncExternalStore(store.subscribe, get, get);
}

/** 対戦履歴入力の選択肢用: 使用回数が多い順の相手デッキ一覧 */
export function useOpponentDecksByUsage() {
  const store = useBattlesStore();
  const get = () => selectOpponentDecksByUsage(store.getState());
  return useSyncExternalStore(store.subscribe, get, get);
}
