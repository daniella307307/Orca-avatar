import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { activityBus } from '../../activity/bus';
import type { NotificationCategory } from '../../activity/events';
import { jsonStorage, shareStore } from '../../platform/storage';
import { MAX_NOTIFICATIONS, NOTIFICATIONS_KEY, type OrcaNotification } from './notification';

interface NotificationState {
  items: OrcaNotification[];
  notify(category: NotificationCategory, title: string, body: string): void;
  markRead(id: string): void;
  markAllRead(): void;
  clear(): void;
}

export const useNotifications = shareStore(create<NotificationState>()(
  persist(
    (set) => ({
      items: [],
      notify: (category, title, body) => {
        const at = Date.now();
        set((s) => ({ items: [{ id: crypto.randomUUID(), category, title, body, at, read: false }, ...s.items].slice(0, MAX_NOTIFICATIONS) }));
        // Only the category reaches the avatar; the title and body stay here.
        activityBus.emit({ type: 'notification.received', category });
      },
      markRead: (id) => set((s) => ({ items: s.items.map((n) => (n.id === id ? { ...n, read: true } : n)) })),
      markAllRead: () => set((s) => ({ items: s.items.map((n) => ({ ...n, read: true })) })),
      clear: () => set({ items: [] }),
    }),
    { name: NOTIFICATIONS_KEY, storage: jsonStorage, partialize: ({ items }) => ({ items }) },
  ),
));

export const useUnreadCount = () => useNotifications((s) => s.items.filter((n) => !n.read).length);
