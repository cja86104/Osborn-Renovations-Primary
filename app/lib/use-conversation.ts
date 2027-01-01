import { useEffect, useState, useSyncExternalStore } from "react";
import { createConversationWatch, type ConversationWatch, type WatchPorts, type WatchState } from "~/lib/conversation-watch";
import type { Conversation, MessageTarget } from "~/lib/messages";
import { tellMessagesRead } from "~/lib/use-unread-messages";

const ports: WatchPorts = {
  async ask(path, { body, signal }) {
    try {
      const response = await fetch(path, {
        cache: "no-store",
        signal,
        ...(body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
      });
      return { status: response.status, body: await response.json() };
    } catch {
      return null;
    }
  },
  now: () => Date.now(),
  told: tellMessagesRead,
};

/** Follows a conversation while its screen is looked at; asks at once on coming back to it, or back online. */
export function useConversation(first: Conversation, target: MessageTarget | null): { state: WatchState; watch: ConversationWatch } {
  const [watch] = useState(() => createConversationWatch(first, target, ports));
  const state = useSyncExternalStore(watch.subscribe, watch.get, watch.get);
  useEffect(() => {
    const looked = () => {
      watch.look(document.visibilityState === "visible");
    };
    // Brought back whole by the browser's back button, still showing what it showed then.
    const shown = (event: PageTransitionEvent) => {
      if (event.persisted) looked();
    };
    looked();
    document.addEventListener("visibilitychange", looked);
    window.addEventListener("online", looked);
    window.addEventListener("pageshow", shown);
    return () => {
      watch.look(false);
      document.removeEventListener("visibilitychange", looked);
      window.removeEventListener("online", looked);
      window.removeEventListener("pageshow", shown);
    };
  }, [watch]);
  return { state, watch };
}
