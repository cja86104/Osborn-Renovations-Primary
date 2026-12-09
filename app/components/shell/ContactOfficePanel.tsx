import { Panel } from "~/components/command/Panel";
import type { Brand } from "~/lib/theme/wordmark";

/**
 * How to reach the office: the company phone and email from company settings, each left out when not set.
 * In-app messaging replaces this in Phase 6.
 */
export function ContactOfficePanel({ brand, className }: { brand: Brand; className?: string }) {
  return (
    <Panel title="Contact the office" className={className}>
      {brand.phone === null && brand.email === null ? (
        <p className="m-0 text-[15px] text-ink-muted">{brand.name}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0 text-[17px]">
          {brand.phone !== null && (
            <li>
              <a href={`tel:${brand.phone.replace(/[^\d+]/g, "")}`} className="inline-flex min-h-11 items-center text-ink underline underline-offset-4 hover:text-accent">
                Call {brand.phone}
              </a>
            </li>
          )}
          {brand.email !== null && (
            <li>
              <a href={`mailto:${brand.email}`} className="inline-flex min-h-11 items-center break-all text-ink underline underline-offset-4 hover:text-accent">
                Email {brand.email}
              </a>
            </li>
          )}
        </ul>
      )}
    </Panel>
  );
}
