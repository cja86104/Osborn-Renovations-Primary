import { Link } from "react-router";
import { Panel } from "~/components/command/Panel";
import type { Brand } from "~/lib/theme/wordmark";

const LINK = "inline-flex min-h-11 items-center text-ink underline underline-offset-4 hover:text-accent";

/**
 * How to reach the office: a message (Phase 6A) first, then the company phone and email from company settings, each left
 * out when not set. `messagesTo` is null for someone with nobody to write to yet.
 */
export function ContactOfficePanel({ brand, messagesTo, className }: { brand: Brand; messagesTo: string | null; className?: string }) {
  return (
    <Panel title="Contact the office" className={className}>
      {messagesTo === null && brand.phone === null && brand.email === null ? (
        <p className="m-0 text-[15px] text-ink-muted">{brand.name}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0 text-[17px]">
          {messagesTo !== null && (
            <li>
              <Link to={messagesTo} className={LINK}>
                Message the office
              </Link>
            </li>
          )}
          {brand.phone !== null && (
            <li>
              <a href={`tel:${brand.phone.replace(/[^\d+]/g, "")}`} className={LINK}>
                Call {brand.phone}
              </a>
            </li>
          )}
          {brand.email !== null && (
            <li>
              <a href={`mailto:${brand.email}`} className={`${LINK} break-all`}>
                Email {brand.email}
              </a>
            </li>
          )}
        </ul>
      )}
    </Panel>
  );
}
