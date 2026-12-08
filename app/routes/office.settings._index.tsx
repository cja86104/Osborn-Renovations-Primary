import { lazy, Suspense, useState } from "react";
import { data, Form, useActionData, useNavigation } from "react-router";
import { Panel } from "~/components/command/Panel";
import { SettingField, SettingValue } from "~/components/settings/SettingsParts";
import { FormMessage } from "~/components/shell/AuthFrame";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { ORG_ROLES } from "~/lib/auth/roles";
import { requireRole } from "~/lib/auth/session.server";
import { companyProfileSchema, getCompanySettings, getMapView, mapLocationSchema, saveCompanyLogo } from "~/lib/company.server";
import { LOGO_MAX_BYTES, LOGO_MAX_LABEL } from "~/lib/files/limits";
import { getFileUrl, UploadError } from "~/lib/files/upload.server";
import type { MapView } from "~/lib/map/map-view";
import type { Route } from "./+types/office.settings._index";

const MapPicker = lazy(() => import("~/components/settings/MapPicker.client"));

/** Where the picker opens before a location is chosen: the continental United States. */
const UNSET_PICKER_VIEW: MapView = { lat: 39.5, lng: -98.35, zoom: 4 };

export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireRole(request, ORG_ROLES);
  const [settings, mapView] = await Promise.all([getCompanySettings(session), getMapView(session.supabase)]);
  const logoUrl = settings.logo_file_id === null ? null : await getFileUrl(session, settings.logo_file_id);
  return data(
    {
      canEdit: session.user.role === "owner",
      settings: {
        legalName: settings.legal_name,
        dba: settings.dba,
        phone: settings.phone,
        email: settings.email,
        addressLine1: settings.address_line1,
        addressLine2: settings.address_line2,
        city: settings.city,
        region: settings.region,
        postalCode: settings.postal_code,
        timezone: settings.timezone,
        brandPrimary: settings.brand_primary,
        brandSecondary: settings.brand_secondary,
        trades: settings.trades,
        insurerName: settings.insurer_name,
        insurerPolicyNumber: settings.insurer_policy_number,
      },
      mapView,
      logoUrl,
      timeZones: Intl.supportedValuesOf("timeZone"),
    },
    { headers: session.headers },
  );
}

type Result = { form: "profile" | "logo" | "map"; ok?: string; error?: string };

export async function action({ request }: Route.ActionArgs) {
  const session = await requireRole(request, ["owner"]);
  const contentLength = Number(request.headers.get("Content-Length") ?? "0");
  if (contentLength > LOGO_MAX_BYTES + 64 * 1024) {
    return data<Result>({ form: "logo", error: `Logos can be up to ${LOGO_MAX_LABEL}.` }, { status: 413, headers: session.headers });
  }
  const form = await request.formData();
  const intent = form.get("intent");
  const reply = (result: Result, status = 200) => data(result, { status, headers: session.headers });

  if (intent === "profile") {
    const parsed = companyProfileSchema.safeParse(Object.fromEntries(form));
    if (!parsed.success) return reply({ form: "profile", error: parsed.error.issues[0]?.message ?? "Check the form." }, 400);
    const v = parsed.data;
    const { data: saved, error } = await session.supabase
      .from("company_settings")
      .update({
        legal_name: v.legalName,
        dba: v.dba,
        phone: v.phone,
        email: v.email,
        address_line1: v.addressLine1,
        address_line2: v.addressLine2,
        city: v.city,
        region: v.region,
        postal_code: v.postalCode,
        timezone: v.timezone,
        brand_primary: v.brandPrimary,
        brand_secondary: v.brandSecondary,
        trades: v.trades,
        insurer_name: v.insurerName,
        insurer_policy_number: v.insurerPolicyNumber,
        updated_by: session.user.id,
      })
      .eq("id", true)
      .select("id");
    if (error !== null) throw error;
    // Success only when the company row actually changed.
    if (saved.length !== 1) return reply({ form: "profile", error: "Nothing was saved. Reload the page and try again." }, 409);
    return reply({ form: "profile", ok: "Company profile saved." });
  }

  if (intent === "logo") {
    const file = form.get("logo");
    if (file instanceof File && file.size > LOGO_MAX_BYTES) {
      return reply({ form: "logo", error: `Logos can be up to ${LOGO_MAX_LABEL}.` }, 413);
    }
    if (!(file instanceof File)) return reply({ form: "logo", error: "Choose a logo file first." }, 400);
    try {
      await saveCompanyLogo(session, Buffer.from(await file.arrayBuffer()), file.name === "" ? null : file.name);
    } catch (error) {
      if (error instanceof UploadError) return reply({ form: "logo", error: error.message }, 400);
      throw error;
    }
    return reply({ form: "logo", ok: "Logo saved." });
  }

  if (intent === "map" || intent === "map-clear") {
    let view: MapView | null = null;
    if (intent === "map") {
      const parsed = mapLocationSchema.safeParse({ lat: form.get("lat"), lng: form.get("lng"), zoom: form.get("zoom") });
      if (!parsed.success) return reply({ form: "map", error: "Move the map to choose a location first." }, 400);
      view = parsed.data;
    }
    const { data: saved, error } = await session.supabase
      .from("company_settings")
      .update({
        map_center_lat: view?.lat ?? null,
        map_center_lng: view?.lng ?? null,
        map_zoom: view?.zoom ?? null,
        updated_by: session.user.id,
      })
      .eq("id", true)
      .select("id");
    if (error !== null) throw error;
    // Success only when the company row actually changed.
    if (saved.length !== 1) return reply({ form: "map", error: "Nothing was saved. Reload the page and try again." }, 409);
    return reply({ form: "map", ok: view === null ? "Map location cleared." : "Map location saved." });
  }

  return reply({ form: "profile", error: "Something went wrong. Please try again." }, 400);
}

const TEXT_FIELDS = [
  { name: "dba", id: "dba", label: "Doing business as", autoComplete: "organization" },
  { name: "phone", id: "phone", label: "Phone", autoComplete: "tel" },
  { name: "email", id: "email", label: "Email", autoComplete: "email" },
  { name: "addressLine1", id: "address-line-1", label: "Address line 1", autoComplete: "address-line1" },
  { name: "addressLine2", id: "address-line-2", label: "Address line 2", autoComplete: "address-line2" },
  { name: "city", id: "city", label: "City", autoComplete: "address-level2" },
  { name: "region", id: "region", label: "State", autoComplete: "address-level1" },
  { name: "postalCode", id: "postal-code", label: "ZIP code", autoComplete: "postal-code" },
  { name: "insurerName", id: "insurer-name", label: "Insurer", autoComplete: "off" },
  { name: "insurerPolicyNumber", id: "insurer-policy-number", label: "Policy number", autoComplete: "off" },
] as const;

function describeView(view: MapView): string {
  return `${view.lat.toFixed(4)}, ${view.lng.toFixed(4)} · zoom ${view.zoom.toFixed(1)}`;
}

export default function CompanySettings({ loaderData }: Route.ComponentProps) {
  const { canEdit, settings, mapView, logoUrl, timeZones } = loaderData;
  const result = useActionData<typeof action>();
  const navigation = useNavigation();
  const busy = (intent: string) => navigation.state !== "idle" && navigation.formData?.get("intent") === intent;
  const message = (form: Result["form"]) =>
    result?.form !== form ? null : result.error !== undefined ? (
      <FormMessage tone="error">{result.error}</FormMessage>
    ) : result.ok !== undefined ? (
      <FormMessage tone="info">{result.ok}</FormMessage>
    ) : null;
  const [pickedView, setPickedView] = useState<MapView | null>(null);
  const [logoTooLarge, setLogoTooLarge] = useState(false);
  const pickerStart = mapView ?? UNSET_PICKER_VIEW;

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
      <Panel title="Company profile">
        {canEdit ? (
          <Form method="post" className="flex flex-col gap-4">
            <input type="hidden" name="intent" value="profile" />
            <SettingField id="legal-name" label="Legal name" htmlFor="legalName" isSet>
              <Input id="legalName" name="legalName" defaultValue={settings.legalName} required maxLength={200} />
            </SettingField>
            <div className="grid gap-4 sm:grid-cols-2">
              {TEXT_FIELDS.map((f) => (
                <SettingField key={f.name} id={f.id} label={f.label} htmlFor={f.name} isSet={settings[f.name] !== null}>
                  <Input id={f.name} name={f.name} defaultValue={settings[f.name] ?? ""} autoComplete={f.autoComplete} />
                </SettingField>
              ))}
            </div>
            <SettingField id="timezone" label="Time zone" htmlFor="timezone" isSet>
              <Input id="timezone" name="timezone" list="time-zones" defaultValue={settings.timezone} required />
              <datalist id="time-zones">
                {timeZones.map((z) => (
                  <option key={z} value={z} />
                ))}
              </datalist>
            </SettingField>
            <div className="grid gap-4 sm:grid-cols-2">
              {(
                [
                  { name: "brandPrimary", id: "brand-primary", label: "Primary color", value: settings.brandPrimary },
                  { name: "brandSecondary", id: "brand-secondary", label: "Accent color", value: settings.brandSecondary },
                ] as const
              ).map((c) => (
                <SettingField key={c.name} id={c.id} label={c.label} htmlFor={c.name} isSet hint="Hex color, like #0F2340.">
                  <div className="flex items-center gap-2">
                    <span aria-hidden="true" className="size-11 shrink-0 rounded-md border border-line" style={{ background: c.value }} />
                    <Input id={c.name} name={c.name} defaultValue={c.value} required pattern="#?[0-9A-Fa-f]{3}([0-9A-Fa-f]{3})?" />
                  </div>
                </SettingField>
              ))}
            </div>
            <SettingField
              id="trades"
              label="Trades"
              htmlFor="trades"
              isSet={settings.trades.length > 0}
              hint="Separate with commas, like Kitchens, Baths, Roofing."
            >
              <Input id="trades" name="trades" defaultValue={settings.trades.join(", ")} />
            </SettingField>
            {message("profile")}
            <Button type="submit" className="self-start" disabled={busy("profile")}>
              {busy("profile") ? "Saving…" : "Save company profile"}
            </Button>
          </Form>
        ) : (
          <dl className="m-0 grid gap-4 sm:grid-cols-2">
            <SettingValue id="legal-name" label="Legal name" value={settings.legalName} />
            {TEXT_FIELDS.map((f) => (
              <SettingValue key={f.name} id={f.id} label={f.label} value={settings[f.name]} />
            ))}
            <SettingValue id="timezone" label="Time zone" value={settings.timezone} />
            <SettingValue id="brand-primary" label="Primary color" value={settings.brandPrimary} />
            <SettingValue id="brand-secondary" label="Accent color" value={settings.brandSecondary} />
            <SettingValue id="trades" label="Trades" value={settings.trades.length > 0 ? settings.trades.join(", ") : null} />
          </dl>
        )}
      </Panel>

      <div className="flex flex-col gap-5">
        <Panel title="Logo">
          <div className="flex flex-col gap-4">
            <div data-testid="field-logo" className="flex min-h-24 items-center justify-center rounded-md border border-line bg-paper p-3">
              {logoUrl === null ? (
                <span className="hud text-[11px] text-ink-muted">Not set yet</span>
              ) : (
                <img src={logoUrl} alt="Company logo" className="max-h-24 max-w-full object-contain" />
              )}
            </div>
            {canEdit && (
              <Form
                method="post"
                encType="multipart/form-data"
                className="flex flex-col gap-3"
                onSubmit={(event) => {
                  // Stop a too-large file here: on Vercel it would otherwise be refused before the app can explain.
                  const input = event.currentTarget.elements.namedItem("logo");
                  const picked = input instanceof HTMLInputElement ? input.files?.[0] : undefined;
                  const tooLarge = picked !== undefined && picked.size > LOGO_MAX_BYTES;
                  setLogoTooLarge(tooLarge);
                  if (tooLarge) event.preventDefault();
                }}
              >
                <input type="hidden" name="intent" value="logo" />
                <SettingField id="logo-file" label="Company logo" htmlFor="logo" isSet={logoUrl !== null} hint={`JPEG, PNG or WebP, up to ${LOGO_MAX_LABEL}.`}>
                  <Input id="logo" name="logo" type="file" accept="image/jpeg,image/png,image/webp" required className="py-2" />
                </SettingField>
                {logoTooLarge ? <FormMessage tone="error">{`Logos can be up to ${LOGO_MAX_LABEL}.`}</FormMessage> : message("logo")}
                <Button type="submit" variant="secondary" className="self-start" disabled={busy("logo")}>
                  {busy("logo") ? "Uploading…" : "Upload logo"}
                </Button>
              </Form>
            )}
          </div>
        </Panel>

        <Panel title="Map location">
          <div className="flex flex-col gap-4">
            <SettingValue id="map-location" label="Office map opens at" value={mapView === null ? null : describeView(mapView)} />
            {canEdit && (
              <>
                <section aria-label="Map location picker" className="relative h-72 overflow-hidden rounded-md border border-line">
                  <Suspense fallback={null}>
                    <MapPicker initial={pickerStart} onViewChange={setPickedView} />
                  </Suspense>
                </section>
                <p className="m-0 text-sm text-ink-muted">Pan and zoom to your service area, then use this view.</p>
                {message("map")}
                <div className="flex flex-wrap gap-2">
                  <Form method="post">
                    <input type="hidden" name="intent" value="map" />
                    <input type="hidden" name="lat" value={pickedView?.lat ?? ""} />
                    <input type="hidden" name="lng" value={pickedView?.lng ?? ""} />
                    <input type="hidden" name="zoom" value={pickedView?.zoom ?? ""} />
                    <Button type="submit" disabled={pickedView === null || busy("map")}>
                      {busy("map") ? "Saving…" : "Use this view"}
                    </Button>
                  </Form>
                  {mapView !== null && (
                    <Form method="post">
                      <input type="hidden" name="intent" value="map-clear" />
                      <Button type="submit" variant="ghost" disabled={busy("map-clear")}>
                        Clear map location
                      </Button>
                    </Form>
                  )}
                </div>
              </>
            )}
          </div>
        </Panel>
      </div>
    </div>
  );
}
