import { data } from "react-router";
import { z } from "zod";
import { requireArea } from "~/lib/auth/area-guard.server";
import { matchCustomers, matchProperty } from "~/lib/leads.server";
import type { Route } from "./+types/api.leads.match";

const query = z.object({
  name: z.string().max(120).default(""),
  phone: z.string().max(40).default(""),
  email: z.string().max(254).default(""),
  line1: z.string().max(120).default(""),
  city: z.string().max(120).default(""),
  region: z.string().max(120).default(""),
  postal: z.string().max(20).default(""),
});

/** Customers and a property that may already be this caller's (New lead, spec §7.2). Owner and office only. */
export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireArea(request, "office");
  const params = query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!params.success) return data({ customers: [], property: null }, { status: 400, headers: session.headers });
  const q = params.data;
  const blankToNull = (v: string) => (v.trim() === "" ? null : v.trim());
  const [customers, property] = await Promise.all([
    matchCustomers(session, { name: q.name, phone: q.phone, email: q.email }),
    matchProperty(session, {
      address_line1: blankToNull(q.line1),
      address_line2: null,
      city: blankToNull(q.city),
      region: blankToNull(q.region),
      postal_code: blankToNull(q.postal),
    }),
  ]);
  session.headers.set("Cache-Control", "private, no-store");
  return data({ customers, property }, { headers: session.headers });
}
