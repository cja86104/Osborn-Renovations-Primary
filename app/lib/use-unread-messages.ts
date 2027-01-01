import { useEffect, useState } from "react";
import type { NavItem } from "~/lib/auth/nav";

const EVERY_MS = 60_000;
const READ = "messages:read";

/** Says a conversation was just read, so the New tags are checked now rather than within the minute. */
export function tellMessagesRead(): void {
  window.dispatchEvent(new Event(READ));
}

/** Calls back when one is. Gives what stops it. */
export function onMessagesRead(listener: () => void): () => void {
  window.addEventListener(READ, listener);
  return () => {
    window.removeEventListener(READ, listener);
  };
}

type Unread = { messages: boolean; notifications: boolean };

async function askUnread(): Promise<Unread | null> {
  try {
    const response = await fetch("/api/messages/unread", { cache: "no-store" });
    const body: unknown = await response.json();
    if (typeof body !== "object" || body === null || !("unread" in body) || !("notifications" in body)) return null;
    return { messages: body.unread === true, notifications: body.notifications === true };
  } catch {
    // No signal: the tags stay as they are.
    return null;
  }
}

function tagged(items: NavItem[], unread: Unread): NavItem[] {
  return items.map((item) => {
    if (item.icon !== "messages" && item.icon !== "notifications") return item;
    const on = item.icon === "messages" ? unread.messages : unread.notifications;
    return { label: item.label, to: item.to, icon: item.icon, ...(on ? { badge: "new" as const } : {}) };
  });
}

/**
 * Keeps the New tags on Messages and Notifications up to date without reloading the page: once a minute while it is
 * looked at, on coming back to it, and when a conversation is read. Reading one reads its notification too. What the
 * page loaded with counts again whenever it reloads.
 */
export function useUnreadMessages(nav: NavItem[], menu: NavItem[]): { nav: NavItem[]; menu: NavItem[] } {
  const [answer, setAnswer] = useState<{ nav: NavItem[]; unread: Unread } | null>(null);
  useEffect(() => {
    let on = true;
    const check = () => {
      if (document.visibilityState !== "visible") return;
      void askUnread().then((unread) => {
        if (on && unread !== null) setAnswer({ nav, unread });
      });
    };
    const timer = window.setInterval(check, EVERY_MS);
    document.addEventListener("visibilitychange", check);
    const stop = onMessagesRead(check);
    return () => {
      on = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
      stop();
    };
  }, [nav]);
  if (answer?.nav !== nav) return { nav, menu };
  return { nav: tagged(nav, answer.unread), menu: tagged(menu, answer.unread) };
}
