import { useState } from "react";
import type { ReactNode } from "react";
import type { Deck } from "../../../types";
import { findDeckByName, normalizeDeckName } from "../../../utils/decks";
import EditableSelectCell from "./EditableSelectCell";

export const ADD_NEW_DECK = "__add_new__";

interface EditableDeckCellProps {
  value: string;
  decks: Deck[];
  /** 指定すると「未選択（空文字）」の選択肢をこのラベルで先頭に置く */
  emptyLabel?: string;
  isEditing: boolean;
  onActivate: () => void;
  onSave: (deckId: string) => void;
  onCancel: () => void;
  onAddDeck: (name: string) => Deck;
  renderDisplay?: () => ReactNode;
  editable?: boolean;
}

export default function EditableDeckCell({
  value,
  decks,
  emptyLabel,
  isEditing,
  onActivate,
  onSave,
  onCancel,
  onAddDeck,
  renderDisplay,
  editable = true,
}: EditableDeckCellProps) {
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [error, setError] = useState("");

  function resetAdding() {
    setAdding(false);
    setNewName("");
    setError("");
  }

  function handleSelectSave(v: string) {
    if (v === ADD_NEW_DECK) {
      setAdding(true);
      return;
    }
    onSave(v);
  }

  function handleAddSubmit() {
    const name = normalizeDeckName(newName);
    if (!name) return;
    if (findDeckByName(decks, name)) {
      setError("同じデッキ名は追加できません");
      return;
    }
    const deck = onAddDeck(name);
    resetAdding();
    onSave(deck.id);
  }

  function handleAddCancel() {
    resetAdding();
    onCancel();
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      handleAddSubmit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      handleAddCancel();
    }
  }

  if (isEditing && adding) {
    return (
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-1">
          <input
            type="text"
            autoFocus
            value={newName}
            onChange={(e) => {
              setNewName(e.target.value);
              setError("");
            }}
            onKeyDown={handleKeyDown}
            onBlur={handleAddCancel}
            placeholder="デッキ名を入力"
            aria-label="新しいデッキ名"
            aria-invalid={error ? true : undefined}
            className="min-w-0 flex-1 rounded border border-brand-cyan/50 px-1 py-0.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-brand-action"
          />
          {/* mousedown で入力欄のフォーカスを外さないようにし、blur でのキャンセルを防ぐ */}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleAddSubmit}
            disabled={!newName.trim()}
            className="shrink-0 rounded bg-brand-action px-2 py-0.5 text-xs font-medium text-white hover:bg-brand-action-hover disabled:opacity-50 disabled:cursor-not-allowed"
          >
            追加
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleAddCancel}
            className="shrink-0 rounded bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700 hover:bg-gray-200"
          >
            キャンセル
          </button>
        </div>
        {error && <p className="text-xs text-red-600">{error}</p>}
      </div>
    );
  }

  const options = [
    ...(emptyLabel !== undefined ? [{ value: "", label: emptyLabel }] : []),
    ...decks.map((d) => ({ value: d.id, label: d.name })),
    { value: ADD_NEW_DECK, label: "+ 新しいデッキを追加" },
  ];

  return (
    <EditableSelectCell
      value={value}
      options={options}
      isEditing={isEditing}
      onActivate={onActivate}
      onSave={handleSelectSave}
      onCancel={onCancel}
      renderDisplay={renderDisplay}
      editable={editable}
    />
  );
}
