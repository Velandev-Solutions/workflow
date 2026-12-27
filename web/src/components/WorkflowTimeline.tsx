import { CheckCircle2, Circle, Loader2, SkipForward } from 'lucide-react';

interface WorkflowTimelineProps {
  modules: Array<{
    id: string;
    name: string;
    status: string;
    completionPct: number;
    position: number;
  }>;
}

export function WorkflowTimeline({ modules }: WorkflowTimelineProps) {
  const sortedModules = [...modules].sort((a, b) => a.position - b.position);

  return (
    <div className="relative">
      {/* Background line */}
      <div className="absolute top-4 left-4 bottom-4 w-0.5 bg-gray-200 dark:bg-gray-700" />
      
      <div className="space-y-6 relative">
        {sortedModules.map((mod, index) => {
          let Icon = Circle;
          let iconColor = 'text-gray-400 bg-white dark:bg-gray-800';
          let textColor = 'text-gray-500 dark:text-gray-400';
          
          if (mod.status === 'completed') {
            Icon = CheckCircle2;
            iconColor = 'text-green-500 bg-white dark:bg-gray-800';
            textColor = 'text-gray-900 dark:text-white font-medium';
          } else if (mod.status === 'in_progress') {
            Icon = Loader2;
            iconColor = 'text-blue-500 bg-white dark:bg-gray-800 animate-spin-slow';
            textColor = 'text-blue-700 dark:text-blue-400 font-medium';
          } else if (mod.status === 'skipped') {
            Icon = SkipForward;
            iconColor = 'text-gray-400 bg-white dark:bg-gray-800';
          }

          return (
            <div key={mod.id} className="flex items-start gap-4">
              <div className={`relative z-10 flex-shrink-0 mt-0.5 rounded-full ${iconColor}`}>
                <Icon size={20} className={mod.status === 'in_progress' ? 'animate-spin' : ''} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex justify-between items-center mb-1">
                  <h4 className={`text-sm truncate ${textColor}`}>
                    {mod.position}. {mod.name}
                  </h4>
                  <span className="text-xs text-gray-500 ml-2">{Math.round(mod.completionPct)}%</span>
                </div>
                <div className="h-1.5 w-full bg-gray-100 dark:bg-gray-700 rounded-full overflow-hidden">
                  <div 
                    className={`h-full rounded-full ${mod.status === 'completed' ? 'bg-green-500' : 'bg-blue-500'}`} 
                    style={{ width: `${mod.completionPct}%` }} 
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
