import { create } from 'zustand';
import { io, Socket } from 'socket.io-client';
import { useNotificationStore } from './notificationStore';
import { queryClient } from '../lib/queryClient';

interface SocketState {
  socket: Socket | null;
  isConnected: boolean;
  currentProjectId: string | null;
  inDispatch: boolean;
  connect: () => void;
  disconnect: () => void;
  joinProject: (projectId: string) => void;
  leaveProject: (projectId: string) => void;
  joinDispatch: () => void;
  leaveDispatch: () => void;
}

export const useSocketStore = create<SocketState>((set, get) => ({
  socket: null,
  isConnected: false,
  currentProjectId: null,
  inDispatch: false,
  connect: () => {
    if (get().socket) return;

    const socket = io(import.meta.env.VITE_SOCKET_URL || 'http://localhost:3001', {
      withCredentials: true,
      reconnection: true,
      reconnectionAttempts: 5,
      reconnectionDelay: 1000,
      // Server requires a JWT in the handshake; resolve lazily so reconnects get a fresh token
      auth: async (cb) => {
        const { useAuthStore } = await import('./authStore');
        cb({ token: useAuthStore.getState().accessToken });
      }
    });

    socket.on('connect', () => {
      set({ isConnected: true });
      // Reconnects drop server-side room membership — rejoin whatever project is open
      const projectId = get().currentProjectId;
      if (projectId) socket.emit('join_project', projectId);
      if (get().inDispatch) socket.emit('join_dispatch');
    });

    socket.on('disconnect', () => {
      set({ isConnected: false });
    });

    socket.on('notification', (data) => {
      useNotificationStore.getState().addNotification(data);
    });

    // Live board/issue sync for every other user viewing the same project
    socket.on('issue:created', (issue: any) => {
      queryClient.invalidateQueries({ queryKey: ['board', issue.projectId] });
      queryClient.invalidateQueries({ queryKey: ['backlog-issues', issue.projectId] });
      queryClient.invalidateQueries({ queryKey: ['sprints', issue.projectId] });
    });
    socket.on('issue:updated', (issue: any) => {
      queryClient.invalidateQueries({ queryKey: ['board', issue.projectId] });
      queryClient.invalidateQueries({ queryKey: ['backlog-issues', issue.projectId] });
      queryClient.invalidateQueries({ queryKey: ['issue', issue.id] });
    });
    socket.on('issue:status_changed', (issue: any) => {
      queryClient.invalidateQueries({ queryKey: ['board', issue.projectId] });
      queryClient.invalidateQueries({ queryKey: ['issue', issue.id] });
    });
    socket.on('comment:added', (comment: any) => {
      queryClient.invalidateQueries({ queryKey: ['issue', comment.issueId] });
    });

    // AI planner: a generation finished/failed, or a plan was applied and created lots of work
    socket.on('plan:updated', () => {
      queryClient.invalidateQueries({ queryKey: ['planner-runs'] });
      queryClient.invalidateQueries({ queryKey: ['planner-run'] });
    });
    socket.on('plan:applied', () => {
      for (const key of ['board', 'backlog-issues', 'sprints', 'test-cases', 'test-summary', 'planner-runs', 'planner-run', 'daily-dispatch', 'my-day']) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
    });

    // Daily workforce dispatch & availability live sync
    const invalidateDaily = () => {
      queryClient.invalidateQueries({ queryKey: ['daily-dispatch'] });
      queryClient.invalidateQueries({ queryKey: ['my-day'] });
      queryClient.invalidateQueries({ queryKey: ['availability-grid'] });
    };
    socket.on('daily:updated', invalidateDaily);
    socket.on('daily:published', invalidateDaily);
    socket.on('daily:availability_updated', invalidateDaily);
    socket.on('daily:blocked', invalidateDaily);
    socket.on('daily:standup_updated', invalidateDaily);

    set({ socket });
  },
  disconnect: () => {
    const socket = get().socket;
    if (socket) {
      socket.disconnect();
      set({ socket: null, isConnected: false, currentProjectId: null, inDispatch: false });
    }
  },
  joinProject: (projectId: string) => {
    set({ currentProjectId: projectId });
    get().socket?.emit('join_project', projectId);
  },
  leaveProject: (projectId: string) => {
    const socket = get().socket;
    socket?.emit('leave_project', projectId);
    if (get().currentProjectId === projectId) set({ currentProjectId: null });
  },
  joinDispatch: () => {
    set({ inDispatch: true });
    get().socket?.emit('join_dispatch');
  },
  leaveDispatch: () => {
    set({ inDispatch: false });
    get().socket?.emit('leave_dispatch');
  }
}));
