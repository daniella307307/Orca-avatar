import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { activityBus } from '../../activity/bus';
import { jsonStorage } from '../../platform/storage';
import { useNotifications } from '../notifications/store';

export interface Task {
  id: string;
  title: string;
  due: number | null;
  done: boolean;
  reminded: boolean;
  createdAt: number;
}

interface TaskState {
  tasks: Task[];
  add(title: string, due: number | null): void;
  toggle(id: string): void;
  remove(id: string): void;
}

export const useTasks = create<TaskState>()(
  persist(
    (set, get) => ({
      tasks: [],
      add: (title, due) =>
        set((s) => ({ tasks: [...s.tasks, { id: crypto.randomUUID(), title, due, done: false, reminded: false, createdAt: Date.now() }] })),
      toggle: (id) => {
        const task = get().tasks.find((t) => t.id === id);
        if (!task) return;
        set((s) => ({ tasks: s.tasks.map((t) => (t.id === id ? { ...t, done: !t.done } : t)) }));
        if (!task.done) activityBus.emit({ type: 'task.completed' });
      },
      remove: (id) => set((s) => ({ tasks: s.tasks.filter((t) => t.id !== id) })),
    }),
    { name: 'orca.tasks.v1', storage: jsonStorage, partialize: ({ tasks }) => ({ tasks }) },
  ),
);

/** Sends one reminder per overdue task. Idempotent: the `reminded` flag guards repeats. */
export function checkDueTasks(now = Date.now()) {
  const due = useTasks.getState().tasks.filter((t) => !t.done && !t.reminded && t.due !== null && t.due <= now);
  if (due.length === 0) return;
  useTasks.setState((s) => ({ tasks: s.tasks.map((t) => (due.some((d) => d.id === t.id) ? { ...t, reminded: true } : t)) }));
  for (const task of due) useNotifications.getState().notify('reminder', 'Task due', `“${task.title}” is due now.`);
}
