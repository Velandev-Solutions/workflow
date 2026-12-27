import { Droppable, Draggable } from '@hello-pangea/dnd';
import { IssueCard } from './IssueCard';
import { Plus, GripVertical } from 'lucide-react';

interface Column {
  id: string;
  name: string;
  color: string;
  category: string;
  issues: any[];
}

export function KanbanColumn({ column, onAddIssue, canDrag = () => true }: { column: Column; onAddIssue?: () => void; canDrag?: (issue: any) => boolean }) {
  return (
    <div className="flex flex-col w-72 flex-shrink-0">
      <div className="flex items-center justify-between px-3 py-2 mb-2">
        <div className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: column.color }} />
          <span className="text-sm font-semibold text-gray-700 dark:text-gray-300">{column.name}</span>
          <span className="text-xs text-gray-400 bg-gray-100 dark:bg-gray-700 px-1.5 py-0.5 rounded-full">
            {column.issues.length}
          </span>
        </div>
        {onAddIssue && (
          <button
            onClick={onAddIssue}
            className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-400 hover:text-gray-600"
          >
            <Plus size={14} />
          </button>
        )}
      </div>
      <Droppable droppableId={column.id}>
        {(provided, snapshot) => (
          <div
            ref={provided.innerRef}
            {...provided.droppableProps}
            className={`flex-1 rounded-xl p-2 min-h-24 space-y-2 transition-colors ${
              snapshot.isDraggingOver
                ? 'bg-blue-50 dark:bg-blue-900/20 border-2 border-blue-300 dark:border-blue-700'
                : 'bg-gray-100 dark:bg-gray-800/50'
            }`}
          >
            {column.issues.map((issue: any, index: number) => (
              <Draggable key={issue.id} draggableId={issue.id} index={index} isDragDisabled={!canDrag(issue)}>
                {(dragProvided, dragSnapshot) => (
                  <div
                    ref={dragProvided.innerRef}
                    {...dragProvided.draggableProps}
                    className="relative group/drag"
                  >
                    {/* Drag handle — separate from the clickable card body */}
                    <div
                      {...dragProvided.dragHandleProps}
                      className="absolute left-0 top-0 bottom-0 w-5 flex items-center justify-center opacity-0 group-hover/drag:opacity-100 cursor-grab active:cursor-grabbing z-10"
                    >
                      <GripVertical size={12} className="text-gray-400" />
                    </div>
                    <div className="pl-4">
                      <IssueCard issue={issue} dragging={dragSnapshot.isDragging} />
                    </div>
                  </div>
                )}
              </Draggable>
            ))}
            {provided.placeholder}
            {column.issues.length === 0 && (
              <div className="text-center py-8 text-gray-400 dark:text-gray-600 text-sm">
                No issues
              </div>
            )}
          </div>
        )}
      </Droppable>
    </div>
  );
}