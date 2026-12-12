import type { NotificationCategory } from '../../activity/events';

/** One inbox entry, as the inbox store persists it. Main writes the same shape when a reminder fires. */
export interface OrcaNotification {
  id: string;
  category: NotificationCategory;
  title: string;
  body: string;
  at: number;
  read: boolean;
}

export const NOTIFICATIONS_KEY = 'orca.notifications.v1';
/** The inbox keeps the newest entries only. */
export const MAX_NOTIFICATIONS = 100;
