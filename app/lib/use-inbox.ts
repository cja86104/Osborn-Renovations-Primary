import { useEffect, useState, useSyncExternalStore } from "react";
import type { Reply } from "~/lib/conversation-watch";
import { createInboxWatch, type InboxAnswer, type InboxPorts, type InboxState, type InboxWatch } from "~/lib/inbox-watch";
import { onMessagesRead } from "~/lib/use-unread-messages";

const ports: InboxPorts = {
  async ask(path, { signal }): Promise<Reply> {
    try {
      const response = await fetch(path, { cache: "no-store", signal });
      return { status: response.status, body: await response.json() };
    } catch {
      return null;
    }
  },
  now: () => Date.now(),
};

/** Follows the inbox while its screen is looked at: also on coming back to it, back online, and when a conversation is read. */
export function useInbox(first: InboxAnswer): { state: InboxState; watch: InboxWatch } {
  const [watch] = useState(() => createInboxWatch(first, ports));
  const state = useSyncExternalStore(watch.subscribe, watch.get, watch.get);
  useEffect(() => {
    const looked = () => {
      watch.look(document.visibilityState === "visible");
    };
    const shown = (event: PageTransitionEvent) => {
      if (event.persisted) looked();
    };
    looked();
    document.addEventListener("visibilitychange", looked);
    window.addEventListener("online", looked);
    window.addEventListener("pageshow", shown);
    const stop = onMessagesRead(() => void watch.check());
    return () => {
      watch.look(false);
      document.removeEventListener("visibilitychange", looked);
      window.removeEventListener("online", looked);
      window.removeEventListener("pageshow", shown);
      stop();
    };
  }, [watch]);
  return { state, watch };
}
