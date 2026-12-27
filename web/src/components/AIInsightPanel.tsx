import { useState } from 'react';
import { Brain, ChevronDown, ChevronRight, Sparkles } from 'lucide-react';

interface AIInsightPanelProps {
  title: string;
  content: string;
  icon?: React.ReactNode;
  defaultOpen?: boolean;
}

export function AIInsightPanel({ title, content, icon, defaultOpen = false }: AIInsightPanelProps) {
  const [isOpen, setIsOpen] = useState(defaultOpen);

  return (
    <div className="bg-indigo-50/50 dark:bg-indigo-900/10 border border-indigo-100 dark:border-indigo-800/30 rounded-lg overflow-hidden">
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="w-full flex items-center justify-between p-3 text-left hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition-colors"
      >
        <div className="flex items-center gap-2">
          {icon || <Brain size={16} className="text-indigo-600 dark:text-indigo-400" />}
          <span className="text-sm font-medium text-indigo-900 dark:text-indigo-300">{title}</span>
        </div>
        {isOpen ? (
          <ChevronDown size={16} className="text-indigo-500" />
        ) : (
          <ChevronRight size={16} className="text-indigo-500" />
        )}
      </button>
      
      {isOpen && (
        <div className="p-4 pt-1 border-t border-indigo-100 dark:border-indigo-800/30">
          <div className="text-sm text-indigo-800 dark:text-indigo-200 whitespace-pre-wrap leading-relaxed">
            {content}
          </div>
        </div>
      )}
    </div>
  );
}
