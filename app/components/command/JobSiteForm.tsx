import { lazy, Suspense, useEffect, useState } from "react";
import { SettingField } from "~/components/settings/SettingsParts";
import { Checkbox } from "~/components/ui/checkbox";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import type { JobSite } from "~/lib/job-site";
import type { MapView } from "~/lib/map/map-view";

const MapPicker = lazy(() => import("~/components/settings/MapPicker.client"));

/** Where the picker opens with neither a pin nor a company map location: the whole United States. */
const UNSET_VIEW: MapView = { lat: 39.5, lng: -98.35, zoom: 4 };
const PIN_ZOOM = 16;

/**
 * Address fields and the map pin for the job forms (spec 2026-12-09 §3: typed address, pin placed by hand). The pin
 * is the center of the small map, marked by a fixed pin; "Put this job on the map" off sends no pin.
 */
export function JobSiteFields({ site, companyView }: { site: JobSite; companyView: MapView | null }) {
  const hasPin = site.site_lat !== null && site.site_lng !== null;
  const [onMap, setOnMap] = useState(hasPin);
  const [center, setCenter] = useState<MapView | null>(null);
  // The picker is browser-only (MapPicker.client): render it once the page runs in the browser.
  const [inBrowser, setInBrowser] = useState(false);
  useEffect(() => {
    setInBrowser(true);
  }, []);
  const start: MapView =
    site.site_lat !== null && site.site_lng !== null ? { lat: site.site_lat, lng: site.site_lng, zoom: PIN_ZOOM } : (companyView ?? UNSET_VIEW);

  return (
    <div className="flex flex-col gap-4">
      <SettingField id="job-address1" label="Street address" htmlFor="address_line1" isSet>
        <Input id="address_line1" name="address_line1" defaultValue={site.address_line1 ?? ""} maxLength={120} autoComplete="address-line1" />
      </SettingField>
      <SettingField id="job-address2" label="Unit, suite or directions" htmlFor="address_line2" isSet>
        <Input id="address_line2" name="address_line2" defaultValue={site.address_line2 ?? ""} maxLength={120} autoComplete="address-line2" />
      </SettingField>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <SettingField id="job-city" label="City or town" htmlFor="city" isSet>
          <Input id="city" name="city" defaultValue={site.city ?? ""} maxLength={120} autoComplete="address-level2" />
        </SettingField>
        <SettingField id="job-region" label="State" htmlFor="region" isSet>
          <Input id="region" name="region" defaultValue={site.region ?? ""} maxLength={120} autoComplete="address-level1" />
        </SettingField>
        <SettingField id="job-postal" label="ZIP" htmlFor="postal_code" isSet>
          <Input id="postal_code" name="postal_code" defaultValue={site.postal_code ?? ""} maxLength={20} autoComplete="postal-code" />
        </SettingField>
      </div>
      <div className="flex items-center gap-3">
        <Checkbox
          id="on_map"
          checked={onMap}
          onCheckedChange={(value) => {
            setOnMap(value === true);
          }}
        />
        <Label htmlFor="on_map">Put this job on the map</Label>
      </div>
      {onMap && (
        <>
          <section aria-label="Job pin picker" className="relative h-64 overflow-hidden rounded-md border border-line">
            {inBrowser && (
              <Suspense fallback={null}>
                <MapPicker initial={start} onViewChange={setCenter} />
              </Suspense>
            )}
            <svg
              viewBox="0 0 32 40"
              aria-hidden="true"
              focusable="false"
              className="pointer-events-none absolute top-1/2 left-1/2 z-[1000] h-10 w-8 -translate-x-1/2 -translate-y-full"
            >
              <path d="M16 39s-13-12.5-13-22.5a13 13 0 0 1 26 0C29 26.5 16 39 16 39z" fill="var(--color-accent)" />
              <circle cx="16" cy="16" r="4.5" fill="var(--cc-deep)" />
            </svg>
          </section>
          <p className="m-0 text-sm text-ink-muted">Move the map until the pin sits on the job site.</p>
        </>
      )}
      <input type="hidden" name="lat" value={onMap && center !== null ? center.lat : ""} />
      <input type="hidden" name="lng" value={onMap && center !== null ? center.lng : ""} />
    </div>
  );
}
