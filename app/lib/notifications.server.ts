import { safeRedirectPath } from "~/lib/auth/redirects";
import { relativeTime } from "~/lib/relative-time";
import type { ServerCtx } from "~/lib/auth/session.server";
import type { Database } from "~/lib/database.types";

export type NotificationRow = Database["public"]["Tables"]["notifications"]["Row"];

export async function listNotifications(
  ctx: ServerCtx,
  opts: { limit: number; before?: string },
): Promise<NotificationRow[]> {
  let query = ctx.supabase
    .from("notifications")
    .select("*")
    .eq("recipient_id", ctx.user.id)
    .order("created_at", { ascending: false })
    .limit(opts.limit);
  if (opts.before !== undefined) query = query.lt("created_at", opts.before);
  const { data, error } = await query;
  if (error !== null) throw error;
  return data;
}

/** Whether the person has anything unread, anything unread about leads (the Leads tile's New tag) and any unread message (0057); one call (0030). */
export async function unreadFlags(ctx: ServerCtx): Promise<{ any: boolean; leads: boolean; messages: boolean }> {
  const { data, error } = await ctx.supabase.rpc("my_unread_flags");
  if (error !== null) throw error;
  const row = data[0];
  // Lead news only ever reaches owner and office; the tag is theirs alone.
  const leadNews = ctx.user.role === "owner" || ctx.user.role === "office";
  return { any: row?.any_unread === true, leads: leadNews && row?.lead_unread === true, messages: row?.message_unread === true };
}

export async function markRead(ctx: ServerCtx, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const { error } = await ctx.supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .in("id", ids)
    .is("read_at", null);
  if (error !== null) throw error;
}

export async function markAllRead(ctx: ServerCtx): Promise<void> {
  const { error } = await ctx.supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("recipient_id", ctx.user.id)
    .is("read_at", null);
  if (error !== null) throw error;
}

export type NotificationSummary = { id: string; title: string; body: string | null; when: string; link: string | null };

/** The newest notifications, shaped for the home panels (relative time; only safe site paths become links). */
export async function latestNotifications(ctx: ServerCtx, limit: number, now = new Date()): Promise<NotificationSummary[]> {
  const rows = await listNotifications(ctx, { limit });
  return rows.map((n) => ({
    id: n.id,
    title: n.title,
    body: n.body,
    when: relativeTime(new Date(n.created_at), now),
    // The database only accepts site paths; checked again so a bad link shows as plain text.
    link: n.link_path === null ? null : safeRedirectPath(n.link_path, "") || null,
  }));
}
