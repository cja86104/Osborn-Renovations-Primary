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

export async function unreadCount(ctx: ServerCtx): Promise<number> {
  const { count, error } = await ctx.supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("recipient_id", ctx.user.id)
    .is("read_at", null);
  if (error !== null) throw error;
  return count ?? 0;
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
