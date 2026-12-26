/** The locked mockup's contract (docs/design/2026-12-17-phase-4-mockups), as contract_for_signer returns it. */
export function rawContract(): Record<string, unknown> {
  const section = (id: string, name: string, optionName: string, price_cents: number, items: string[]) => ({
    id,
    name,
    recommended_option_id: `${id}-opt`,
    options: [{ id: `${id}-opt`, name: optionName, price_cents, includes: items.map((description) => ({ description, allowance_cents: null })) }],
  });
  return {
    title: "Kitchen remodel",
    address: "418 Walnut St, Carlisle PA",
    revision: 1,
    price_view: "option_totals",
    parties: {
      company: { legal_name: "Osborn Renovations LLC", identifiers: [{ label: "PA HIC", value: "PA000000" }], insurer: { name: "Keystone Mutual", policy: "KM-1" } },
      homeowners: [
        { name: "Dana Miller", email: "dana.miller@example.com" },
        { name: "Sam Miller", email: "sam.miller@example.com" },
      ],
    },
    sections: [
      section("cab", "Cabinets", "Better", 1195000, ["Maple shaker cabinets with soft-close doors and drawers", "Cabinet installation"]),
      section("ctr", "Countertops", "Better", 528000, ["Quartz countertops", "Undermount sink cutout"]),
      section("flr", "Flooring", "Standard", 325000, ["Luxury vinyl plank flooring", "Floor preparation and installation"]),
    ],
    exclusions: "Moving appliances out.",
    total_cents: 2048000,
    schedule: [
      { name: "Deposit", amount_cents: 682667, due_kind: "on_signing", due_on: null, stage: null },
      { name: "Cabinets installed", amount_cents: 682667, due_kind: "at_stage", due_on: null, stage: "Cabinets set and level" },
      { name: "Completion", amount_cents: 682666, due_kind: "on_date", due_on: "2027-03-26", stage: null },
    ],
    start_on: "2027-02-08",
    finish_on: "2027-03-26",
    trade_partners: [{ name: "Keystone Plumbing", trade: "Plumbing" }],
    terms: [
      { key: "t1", title: "Scope of work", text: "Scope text.", initial: true },
      { key: "t2", title: "Changes to the work", text: "Changes text.", initial: true },
      { key: "t3", title: "Payment and late payment", text: "Payment text.", initial: true },
      { key: "warranty", title: "Warranty", text: "One year on workmanship.", initial: true },
    ],
    warranty_terms: null,
    payment_terms: "Due on receipt.",
    sent_at: "2026-12-19T15:00:00Z",
    sha256: "5f2c8d4e1b9a7c3f60e2d815ab4c9f71e03d6b28c4a5f9170d2e6b83a1c4a91e",
  };
}
