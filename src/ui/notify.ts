import { useEffect } from 'react';
import { describeDays, notificationsDue } from '../core/reminders';
import { today } from '../core/time';
import type { Reminder } from '../data/model';
import { isNative } from '../data/photos';

const STORE = 'ride-notified';
export const notifySupported = () => !isNative && typeof window !== 'undefined' && 'Notification' in window;
export const notifyPermission = () => notifySupported() ? Notification.permission : 'unsupported';

export function registerWorker() {
  if (isNative || !('serviceWorker' in navigator) || location.protocol === 'file:') return;
  void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
}

export async function requestNotify() {
  if (!notifySupported()) return 'unsupported';
  return Notification.requestPermission();
}

async function show(title: string, body: string, tag: string) {
  const options = { body, tag, icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', data: { url: '/app/' } };
  const registration = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration('/') : undefined;
  if (registration) await registration.showNotification(title, options);
  else new Notification(title, options);
}

/** 開啟 App 時與每小時檢查一次，到提前期間及當天各跳一次通知 */
export function checkReminders(reminders: readonly Reminder[]) {
  if (notifyPermission() !== 'granted') return;
  const sent = new Set<string>(JSON.parse(localStorage.getItem(STORE) ?? '[]'));
  const due = notificationsDue(reminders, today(), sent);
  if (!due.length) return;
  for (const { key, item } of due) {
    sent.add(key);
    const when = item.date.slice(5).replace('-', '/') + '（' + describeDays(item.daysLeft) + '）';
    void show('RideWell 提醒：' + item.reminder.title, [when, item.reminder.note].filter(Boolean).join('・'), key).catch(() => undefined);
  }
  localStorage.setItem(STORE, JSON.stringify([...sent].slice(-500)));
}

export function useReminderNotifications(reminders: readonly Reminder[]) {
  useEffect(() => {
    checkReminders(reminders);
    const timer = window.setInterval(() => checkReminders(reminders), 3_600_000);
    return () => window.clearInterval(timer);
  }, [reminders]);
}
