import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { activityBus } from '../../activity/bus';
import type { NotificationCategory } from '../../activity/events';
import { jsonStorage } from '../../platform/storage';

export interface OrcaNotification {
  id: string;
  category: NotificationCategory;
  title: string;
  body: string;
  at: number;
  read: boolean;
}

interface NotificationState {
  items: OrcaNotification[];
  notify(category: NotificationCategory, title: string, body: string): void;
  markRead(id: string): void;
  markAllRead(): void;
  clear(): void;
}

export const useNotifications = create<NotificationState>()(
  persist(
    (set) => ({
      items: [],
      notify: (category, title, body) => {
        const at = Date.now();
        set((s) => ({ items: [{ id: crypto.randomUUID(), category, title, body, at, read: false }, ...s.items].slice(0, 100) }));
        // Only the category reaches the avatar; the title and body stay here.
        activityBus.emit({ type: 'notification.received', category });
      },
      markRead: (id) => set((s) => ({ items: s.items.map((n) => (n.id === id ? { ...n, read: true } : n)) })),
      markAllRead: () => set((s) => ({ items: s.items.map((n) => ({ ...n, read: true })) })),
      clear: () => set({ items: [] }),
    }),
    { name: 'orca.notifications.v1', storage: jsonStorage, partialize: ({ items }) => ({ items }) },
  ),
);

export const useUnreadCount = () => useNotifications((s) => s.items.filter((n) => !n.read).length);
