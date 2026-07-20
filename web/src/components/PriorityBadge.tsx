import { ArrowUp, ArrowDown, Minus, Zap } from 'lucide-react';

const PRIORITY_CONFIG = {
  critical: { label: 'Critical', color: '#DC2626', Icon: Zap },
  high: { label: 'High', color: '#F97316', Icon: ArrowUp },
  medium: { label: 'Medium', color: '#F59E0B', Icon: Minus },
  low: { label: 'Low', color: '#6B7280', Icon: ArrowDown },
  none: { label: 'None', color: '#9CA3AF', Icon: Minus },
};

export function PriorityBadge({ priority, showLabel = true }: { priority: string; showLabel?: boolean }) {
  const cfg = PRIORITY_CONFIG[priority as keyof typeof PRIORITY_CONFIG] || PRIORITY_CONFIG.none;
  return (
    <span className="inline-flex items-center gap-1" title={cfg.label}>
      <cfg.Icon size={14} style={{ color: cfg.color }} />
      {showLabel && <span className="text-xs text-gray-600 dark:text-gray-400">{cfg.label}</span>}
    </span>
  );
}