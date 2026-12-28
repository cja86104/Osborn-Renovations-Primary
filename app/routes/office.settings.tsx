import { useRef } from "react";
import { data, NavLink, Outlet, useMatch } from "react-router";
import { ScrollIndicator } from "~/components/ui/scroll-indicator";
import { ORG_ROLES } from "~/lib/auth/roles";
import { requireRole } from "~/lib/auth/session.server";
import { cn } from "~/lib/utils";
import type { Route } from "./+types/office.settings";

const SECTIONS = [
  { to: "/office/settings", label: "Company" },
  { to: "/office/settings/identifiers", label: "Identifiers" },
  { to: "/office/settings/financial", label: "Financial" },
  { to: "/office/settings/labor-rates", label: "Labor rates" },
  { to: "/office/settings/terms", label: "Terms" },
  { to: "/office/settings/payments", label: "Payments" },
  { to: "/office/settings/notifications", label: "Notifications" },
  { to: "/office/settings/leads", label: "Leads" },
] as const;

/** Company settings: owner edits; office reads (RLS enforces the same); everyone else gets 403. */
export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireRole(request, ORG_ROLES);
  return data({ canEdit: session.user.role === "owner" }, { headers: session.headers });
}

export function meta() {
  return [{ title: "Company settings" }];
}

export default function SettingsLayout({ loaderData }: Route.ComponentProps) {
  const sections = useRef<HTMLElement>(null);
  const onLeads = useMatch("/office/settings/leads") !== null;
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="m-0">Company settings</h1>
        {/* Settings · Leads is the one section office edits too (Phase 2 spec §7.7). */}
        {!loaderData.canEdit && !onLeads && (
          <p className="hud m-0 text-[11px] text-ink-muted">Read only — the owner changes these</p>
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        <nav
          ref={sections}
          aria-label="Settings sections"
          className="-mx-1 flex gap-1 overflow-x-auto border-b border-line pb-px [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {SECTIONS.map((s) => (
            <NavLink
              key={s.to}
              to={s.to}
              end
              className={({ isActive }) =>
                cn(
                  "hud inline-flex min-h-11 shrink-0 items-center border-b-2 px-3 text-[12px] text-ink-muted hover:text-ink",
                  isActive ? "border-accent text-ink" : "border-transparent",
                )
              }
            >
              {s.label}
            </NavLink>
          ))}
        </nav>
        <ScrollIndicator target={sections} />
      </div>
      <Outlet />
    </div>
  );
}
