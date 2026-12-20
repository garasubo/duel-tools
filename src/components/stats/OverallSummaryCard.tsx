import type { StatsSplitMode, WinLoss, WinLossBreakdown } from '../../hooks/useStats';
import { pickSplit, STATS_SPLIT_LABELS } from './statsSplit';

interface OverallSummaryCardProps {
  overall: WinLoss;
  breakdown: WinLossBreakdown;
  coinToss: WinLoss;
  splitMode: StatsSplitMode;
}

function winRateText(stats: WinLoss): string {
  if (stats.total === 0) return '—';
  return `${(stats.winRate * 100).toFixed(1)}%`;
}

function winRateColor(stats: WinLoss): string {
  if (stats.total === 0) return 'text-gray-400';
  if (stats.winRate > 0.5) return 'text-emerald-700';
  if (stats.winRate < 0.5) return 'text-red-700';
  return 'text-gray-700';
}

interface SubCardProps {
  label: string;
  stats: WinLoss;
}

function SubCard({ label, stats }: SubCardProps) {
  return (
    <div className="bg-gray-50 rounded-lg p-3 flex flex-col gap-1">
      <span className="text-xs font-medium text-gray-500">{label}</span>
      {stats.total === 0 ? (
        <span className="text-xs text-gray-400">記録なし</span>
      ) : (
        <>
          <span className={`text-lg font-bold ${winRateColor(stats)}`}>{winRateText(stats)}</span>
          <span className="text-xs text-gray-500">
            {stats.win}勝 {stats.loss}敗
          </span>
        </>
      )}
    </div>
  );
}

export default function OverallSummaryCard({
  overall,
  breakdown,
  coinToss,
  splitMode,
}: OverallSummaryCardProps) {
  const [left, right] = pickSplit(breakdown, splitMode);
  const [leftLabel, rightLabel] = STATS_SPLIT_LABELS[splitMode];
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4 flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2">
        <div className="flex items-baseline gap-3">
          <span className="text-sm font-semibold text-gray-700">総合勝率</span>
          <span className={`text-3xl font-bold ${winRateColor(overall)}`}>
            {winRateText(overall)}
          </span>
          {overall.total > 0 && (
            <span className="text-sm text-gray-500">
              {overall.win}勝 {overall.loss}敗 / {overall.total}試合
            </span>
          )}
        </div>
        <div className="flex items-baseline gap-2">
          <span className="text-sm font-semibold text-gray-700">コイントス表率</span>
          <span className="text-xl font-bold text-gray-700">{winRateText(coinToss)}</span>
          {coinToss.total > 0 && (
            <span className="text-sm text-gray-500">
              {coinToss.win}表 {coinToss.loss}裏
            </span>
          )}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <SubCard label={leftLabel} stats={left} />
        <SubCard label={rightLabel} stats={right} />
      </div>
    </div>
  );
}
