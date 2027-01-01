import { index, layout, type RouteConfig, route } from "@react-router/dev/routes";

/** Messages, notifications and account exist in every area; each area mounts the same page modules under its own path. */
function areaPages(area: "portal" | "sub" | "field") {
  return [
    // The office has its own inbox (Phase 6A).
    route("messages", "routes/messages._index.tsx", { id: `${area}-messages` }),
    route("messages/:where", "routes/messages.$where.tsx", { id: `${area}-conversation` }),
    route("notifications", "routes/office.notifications.tsx", { id: `${area}-notifications` }),
    route("account", "routes/office.account.tsx", { id: `${area}-account` }),
  ];
}

export default [
  index("routes/_index.tsx"),
  route("office", "routes/office.tsx", [
    // The home is a layout so the job panel opens over the map (spec 2026-12-09 §5.2).
    layout("routes/office._home.tsx", [
      index("routes/office._index.tsx"),
      route("jobs/:jobId", "routes/office.jobs.$jobId.tsx"),
    ]),
    // Pages of their own rather than panels over the map: the contract form and the owner's countersign (Phase 4).
    route("jobs/:jobId/contract", "routes/office.jobs.$jobId.contract.tsx"),
    route("jobs/:jobId/countersign", "routes/office.jobs.$jobId.countersign.tsx"),
    // Take payment for a quick job, as crew see it (Phase 5B).
    route("jobs/:jobId/pay", "routes/office.jobs.$jobId.pay.tsx"),
    route("money", "routes/office.money.tsx"),
    // The list stays beside an open conversation on a desktop (Phase 6A).
    route("messages", "routes/office.messages.tsx", [
      index("routes/office.messages._index.tsx"),
      route("channel", "routes/office.messages.channel.tsx"),
      route(":where", "routes/office.messages.$where.tsx"),
      route(":where/people", "routes/office.messages.$where.people.tsx"),
    ]),
    route("leads", "routes/office.leads.tsx"),
    route("leads/new", "routes/office.leads.new.tsx"),
    route("leads/:leadId", "routes/office.leads.$leadId.tsx"),
    route("leads/:leadId/estimate", "routes/office.leads.$leadId.estimate.tsx"),
    route("site-visits", "routes/office.site-visits.tsx"),
    route("projects", "routes/office.projects.tsx"),
    route("projects/quick", "routes/office.projects.quick.tsx"),
    route("trade-partners", "routes/office.trade-partners.tsx"),
    route("people", "routes/office.people.tsx"),
    route("library", "routes/office.library.tsx"),
    route("notifications", "routes/office.notifications.tsx"),
    route("account", "routes/office.account.tsx"),
    route("settings", "routes/office.settings.tsx", [
      index("routes/office.settings._index.tsx"),
      route("identifiers", "routes/office.settings.identifiers.tsx"),
      route("financial", "routes/office.settings.financial.tsx"),
      route("labor-rates", "routes/office.settings.labor-rates.tsx"),
      route("terms", "routes/office.settings.terms.tsx"),
      route("payments", "routes/office.settings.payments.tsx"),
      route("notifications", "routes/office.settings.notifications.tsx"),
      route("leads", "routes/office.settings.leads.tsx"),
    ]),
  ]),
  route("portal", "routes/portal.tsx", [
    index("routes/portal._index.tsx"),
    route("proposals/:proposalId", "routes/portal.proposals.$proposalId.tsx"),
    route("contracts/:contractId", "routes/portal.contracts.$contractId.tsx"),
    route("invoices/:invoiceId", "routes/portal.invoices.$invoiceId.tsx"),
    ...areaPages("portal"),
  ]),
  // The proposal PDF: a resource route outside the portal layout (a redirect to a short-lived signed link).
  route("portal/proposals/:proposalId/pdf", "routes/portal.proposals.$proposalId.pdf.ts"),
  // The contract PDF, as sent or signed by everyone: a redirect like the proposal's.
  route("portal/contracts/:contractId/pdf", "routes/portal.contracts.$contractId.pdf.ts"),
  // The invoice PDF as sent: a redirect like the proposal's (Phase 5A).
  route("portal/invoices/:invoiceId/pdf", "routes/portal.invoices.$invoiceId.pdf.ts"),
  // View PDF on the office's Proposal card: outside the office layout for the same reason.
  route("office/proposals/:proposalId/pdf", "routes/office.proposals.$proposalId.pdf.ts"),
  route("office/contracts/:revisionId/pdf", "routes/office.contracts.$revisionId.pdf.ts"),
  // Preview and View PDF on the Payments card (Phase 5A).
  route("office/invoices/:invoiceId/pdf", "routes/office.invoices.$invoiceId.pdf.ts"),
  route("sub", "routes/sub.tsx", [index("routes/sub._index.tsx"), ...areaPages("sub")]),
  route("field", "routes/field.tsx", [index("routes/field._index.tsx"), route("jobs/:jobId/pay", "routes/field.jobs.$jobId.pay.tsx"), ...areaPages("field")]),
  route("auth/sign-in", "routes/auth.sign-in.tsx"),
  route("auth/callback", "routes/auth.callback.tsx"),
  route("auth/sign-out", "routes/auth.sign-out.tsx"),
  route("invite/:token", "routes/invite.$token.tsx"),
  route("proposal/:key", "routes/proposal.$key.tsx"),
  // A quick job's payment page, for whoever holds its link: no login (Phase 5B).
  route("pay/:key", "routes/pay.$key.tsx"),
  route("sign/:key", "routes/sign.$key.tsx"),
  route("manifest.webmanifest", "routes/manifest[.]webmanifest.ts"),
  route("icons/:file", "routes/icons.$file.ts"),
  route("api/files/upload", "routes/api.files.upload.ts"),
  route("api/files/:id/url", "routes/api.files.$id.url.ts"),
  route("api/files/sign-upload", "routes/api.files.sign-upload.ts"),
  route("api/files/:id/ready", "routes/api.files.$id.ready.ts"),
  route("api/geocode", "routes/api.geocode.ts"),
  route("api/leads/match", "routes/api.leads.match.ts"),
  // What Take payment asks every few seconds, and where it sends a total.
  route("api/quick-jobs/:jobId", "routes/api.quick-jobs.$jobId.ts"),
  // An open conversation asks these itself, not through the router (Phase 6A).
  route("api/messages/send", "routes/api.messages.send.ts"),
  route("api/messages/files", "routes/api.messages.files.ts"),
  route("api/messages/inbox", "routes/api.messages.inbox.ts"),
  route("api/messages/recipients", "routes/api.messages.recipients.ts"),
  route("api/messages/unread", "routes/api.messages.unread.ts"),
  route("api/messages/:conversationId", "routes/api.messages.$conversationId.ts"),
  route("api/cron/outbound", "routes/api.cron.outbound.ts"),
  // Stripe's messages about online payments (Phase 5A); the address is set in Stripe's dashboard.
  route("api/stripe/webhook", "routes/api.stripe.webhook.ts"),
] satisfies RouteConfig;
