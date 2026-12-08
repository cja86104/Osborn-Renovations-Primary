const USD = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

/** Integer cents as US dollars, like $1,234.50. Money is stored in cents everywhere. */
export function formatCents(cents: number): string {
  return USD.format(cents / 100);
}
