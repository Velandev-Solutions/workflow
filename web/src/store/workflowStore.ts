import { create } from 'zustand';

interface WorkflowState {
  activeWorkflowId: string | null;
  setActiveWorkflow: (id: string | null) => void;
}

export const useWorkflowStore = create<WorkflowState>((set) => ({
  activeWorkflowId: null,
  setActiveWorkflow: (id) => set({ activeWorkflowId: id }),
}));
