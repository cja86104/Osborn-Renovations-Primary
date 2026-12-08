/** Ids of the rate in effect for each role on `today` (YYYY-MM-DD): the latest one already started. */
export function currentRateIds(
  rates: readonly { id: string; role: string; effective_from: string }[],
  today: string,
): Set<string> {
  const best = new Map<string, { id: string; from: string }>();
  for (const rate of rates) {
    if (rate.effective_from > today) continue;
    const held = best.get(rate.role);
    if (held === undefined || rate.effective_from > held.from) best.set(rate.role, { id: rate.id, from: rate.effective_from });
  }
  return new Set([...best.values()].map((b) => b.id));
}
