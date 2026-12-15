// トグルボタン群の次の選択値。選択中の値をもう一度押すと解除する。
export function getNextToggleSelection<T>(current: T | null, selected: T): T | null {
  return current === selected ? null : selected;
}
