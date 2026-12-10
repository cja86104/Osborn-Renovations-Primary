/** Trade partner company statuses (0013): `inactive` is shown as "Not on a project". Safe in the browser bundle. */
export const TRADE_PARTNER_STATUSES = ["active", "inactive", "removed"] as const;
export type TradePartnerStatus = (typeof TRADE_PARTNER_STATUSES)[number];

const LABELS: Record<TradePartnerStatus, string> = { active: "Active", inactive: "Not on a project", removed: "Removed" };

export function tradePartnerStatusLabel(status: TradePartnerStatus): string {
  return LABELS[status];
}

export function isTradePartnerStatus(value: string): value is TradePartnerStatus {
  return (TRADE_PARTNER_STATUSES as readonly string[]).includes(value);
}
