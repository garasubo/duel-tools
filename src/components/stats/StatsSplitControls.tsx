import type { StatsSplitMode } from '../../hooks/useStats';

const MODE_OPTIONS: { value: StatsSplitMode; label: string }[] = [
  { value: 'coin', label: 'コイン表/裏' },
  { value: 'turn', label: '先攻/後攻' },
];

interface StatsSplitControlsProps {
  mode: StatsSplitMode;
  onModeChange: (mode: StatsSplitMode) => void;
}

export default function StatsSplitControls({
  mode,
  onModeChange,
}: StatsSplitControlsProps) {
  return (
    <div className="flex flex-wrap items-center gap-4">
      <div className="flex items-center gap-2">
        <span className="text-sm text-gray-600">内訳</span>
        <div className="inline-flex rounded-lg border border-gray-300 overflow-hidden">
          {MODE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              aria-pressed={mode === opt.value}
              onClick={() => onModeChange(opt.value)}
              className={`text-sm px-3 py-1 transition-colors ${
                mode === opt.value
                  ? 'bg-brand-action text-white'
                  : 'bg-white text-gray-600 hover:bg-gray-50'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
