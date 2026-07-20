import { create } from 'zustand';
import { api } from '../api/client';

export interface Notification {
  id: string;
  type: string;
  message: string;
  read: boolean;
  createdAt: string;
}

interface NotificationState {
  notifications: Notification[];
  unreadCount: number;
  fetchNotifications: () => Promise<void>;
  markAsRead: (id: string) => Promise<void>;
  addNotification: (notification: Notification) => void;
  setUnreadCount: (count: number) => void;
}

export const useNotificationStore = create<NotificationState>((set, get) => ({
  notifications: [],
  unreadCount: 0,
  fetchNotifications: async () => {
    const res = await api.get('/notifications');
    const notifications = res.data.data;
    set({
      notifications,
      unreadCount: notifications.filter((n: Notification) => !n.read).length
    });
  },
  markAsRead: async (id) => {
    await api.put(`/notifications/${id}/read`);
    const notifications = get().notifications.map(n => 
      n.id === id ? { ...n, read: true } : n
    );
    set({
      notifications,
      unreadCount: notifications.filter(n => !n.read).length
    });
  },
  addNotification: (notification) => {
    set((state) => ({
      notifications: [notification, ...state.notifications],
      unreadCount: state.unreadCount + 1
    }));
  },
  setUnreadCount: (count: number) => {
    set({ unreadCount: count });
  }
}));
