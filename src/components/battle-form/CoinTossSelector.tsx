import ToggleButton, {
  ToggleButtonGroup,
} from "../ui/ToggleButton";
import type { CoinToss } from "../../types";
import { getNextToggleSelection } from "./turnOrderSelection";

const OPTIONS: { value: CoinToss; label: string }[] = [
  { value: "heads", label: "表" },
  { value: "tails", label: "裏" },
];

export interface CoinTossSelectorProps {
  value: CoinToss | null;
  onChange: (coinToss: CoinToss | null) => void;
}

export default function CoinTossSelector({
  value,
  onChange,
}: CoinTossSelectorProps) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-sm font-medium text-gray-700">コイン</span>
      <ToggleButtonGroup label="コイン選択">
        {OPTIONS.map((opt) => (
          <ToggleButton
            key={opt.value}
            isSelected={value === opt.value}
            onClick={() => onChange(getNextToggleSelection(value, opt.value))}
          >
            {opt.label}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
    </div>
  );
}
