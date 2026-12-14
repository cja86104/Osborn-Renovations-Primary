import { SettingField } from "~/components/settings/SettingsParts";
import { Input } from "~/components/ui/input";
import { Textarea } from "~/components/ui/textarea";
import type { JobAddressColumns } from "~/lib/job-site";
import { formatPhone } from "~/lib/leads";

/** What the fields start with: an existing company's saved values, or nothing for Add company. */
export type TradePartnerFieldValues = {
  name: string;
  trade: string | null;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  address: JobAddressColumns;
  notes: string | null;
};

/**
 * Add company and Edit company (spec 2026-12-14): name, trade, main contact, phone, email, address and office notes.
 * `idPrefix` keeps field ids unique when an edit form is open beside the Add panel. Limits are checked on the server
 * (0034), which also turns the phone into digits and lowercases the email. No maxLength: browsers count UTF-16 units,
 * so an emoji would count twice; the server counts characters as Postgres does.
 */
export function TradePartnerFields({ values, idPrefix, autoFocus = false }: { values: TradePartnerFieldValues | null; idPrefix: string; autoFocus?: boolean }) {
  const id = (name: string) => `${idPrefix}-${name}`;
  const address = values?.address;
  return (
    <>
      <SettingField id={id("name-field")} label="Company name" htmlFor={id("name")} isSet>
        <Input id={id("name")} name="name" required autoFocus={autoFocus} defaultValue={values?.name ?? ""} />
      </SettingField>
      <SettingField id={id("trade-field")} label="Trade" htmlFor={id("trade")} isSet hint="For example: Plumbing, Electrical, Tile & finishes.">
        <Input id={id("trade")} name="trade" defaultValue={values?.trade ?? ""} />
      </SettingField>
      <SettingField id={id("contact-field")} label="Main contact" htmlFor={id("contactName")} isSet>
        <Input id={id("contactName")} name="contactName" autoComplete="off" defaultValue={values?.contactName ?? ""} />
      </SettingField>
      <div className="grid gap-4 sm:grid-cols-2">
        <SettingField id={id("phone-field")} label="Phone" htmlFor={id("phone")} isSet>
          <Input
            id={id("phone")}
            name="phone"
            type="tel"
            inputMode="tel"
           
            autoComplete="off"
            defaultValue={values?.phone === null || values?.phone === undefined ? "" : formatPhone(values.phone)}
          />
        </SettingField>
        <SettingField id={id("email-field")} label="Email" htmlFor={id("email")} isSet>
          <Input id={id("email")} name="email" type="email" autoComplete="off" defaultValue={values?.email ?? ""} />
        </SettingField>
      </div>
      <SettingField id={id("address1-field")} label="Street address" htmlFor={id("address_line1")} isSet>
        <Input id={id("address_line1")} name="address_line1" autoComplete="off" defaultValue={address?.address_line1 ?? ""} />
      </SettingField>
      <SettingField id={id("address2-field")} label="Unit or suite" htmlFor={id("address_line2")} isSet>
        <Input id={id("address_line2")} name="address_line2" autoComplete="off" defaultValue={address?.address_line2 ?? ""} />
      </SettingField>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <SettingField id={id("city-field")} label="City or town" htmlFor={id("city")} isSet>
          <Input id={id("city")} name="city" autoComplete="off" defaultValue={address?.city ?? ""} />
        </SettingField>
        <SettingField id={id("region-field")} label="State" htmlFor={id("region")} isSet>
          <Input id={id("region")} name="region" autoComplete="off" defaultValue={address?.region ?? ""} />
        </SettingField>
        <SettingField id={id("postal-field")} label="ZIP" htmlFor={id("postal_code")} isSet>
          <Input id={id("postal_code")} name="postal_code" autoComplete="off" defaultValue={address?.postal_code ?? ""} />
        </SettingField>
      </div>
      <SettingField id={id("notes-field")} label="Office notes" htmlFor={id("notes")} isSet hint="Only you and the office can see this.">
        <Textarea id={id("notes")} name="notes" rows={3} defaultValue={values?.notes ?? ""} />
      </SettingField>
    </>
  );
}
