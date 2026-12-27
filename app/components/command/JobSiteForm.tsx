import { Component, lazy, type ReactNode, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useFetcher } from "react-router";
import { SettingField } from "~/components/settings/SettingsParts";
import { Checkbox } from "~/components/ui/checkbox";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { addressKey, geocodeLine, normalizeLine, type JobAddressColumns, type JobSite, type PinSource } from "~/lib/job-site";
import type { MapView } from "~/lib/map/map-view";
import type { action as geocodeAction } from "~/routes/api.geocode";

const MapPicker = lazy(() => import("~/components/settings/MapPicker.client"));

/** Where the picker opens with neither a pin nor a company map location: the whole United States. */
const UNSET_VIEW: MapView = { lat: 39.5, lng: -98.35, zoom: 4 };
const PIN_ZOOM = 16;

const ADDRESS_KEYS = ["address_line1", "address_line2", "city", "region", "postal_code"] as const;

/** What the small map says after asking where the address is (spec 2026-12-10 §4). */
const LOOKUP_NOTES = {
  not_found: "We couldn't find that address on the map. Check it, or drag the map to place the pin.",
  not_enough: "Add the street and the town or ZIP to find it on the map.",
  unavailable: "The map lookup didn't answer. Saving will try again, or drag the map to place the pin.",
} as const;

function readAddress(form: HTMLFormElement): JobAddressColumns {
  const fields = new FormData(form);
  const value = (key: (typeof ADDRESS_KEYS)[number]) => {
    const raw = fields.get(key);
    return typeof raw === "string" && raw.trim() !== "" ? raw.trim() : null;
  };
  return {
    address_line1: value("address_line1"),
    address_line2: value("address_line2"),
    city: value("city"),
    region: value("region"),
    postal_code: value("postal_code"),
  };
}

/** A pin picker that fails to load (its chunk, or WebGL-free Leaflet setup) leaves the rest of the form working. */
class PickerErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override componentDidCatch(error: Error): void {
    console.warn("Pin picker failed:", error.message);
  }

  override render(): ReactNode {
    if (this.state.failed) {
      return (
        <p className="m-0 flex h-full items-center justify-center p-4 text-center text-[15px] text-ink-muted">
          The map couldn&apos;t load. The job keeps its current pin; reload the page to move it.
        </p>
      );
    }
    return this.props.children;
  }
}

/**
 * Address fields and the map pin for the job forms (spec 2026-12-10 §4). With "Put this job on the map" ticked, the
 * small map moves to the typed address (asked of `/api/geocode` when an address field is left) and the server pins the
 * job there on save. Moving the map marks the pin as placed by hand (`pin_source=hand`), which the server keeps.
 * `pinSource` is how the job's stored pin was set (null: no pin, or a pin saved before 10 Dec, looked up again).
 */
export function JobSiteFields({ site, companyView, pinSource: storedSource }: { site: JobSite; companyView: MapView | null; pinSource: PinSource | null }) {
  const hasPin = site.site_lat !== null && site.site_lng !== null;
  const [onMap, setOnMap] = useState(hasPin);
  const [center, setCenter] = useState<MapView | null>(null);
  // Where the address lookup put the map; it reopens there (MapPicker rebuilds when its start numbers change).
  const [target, setTarget] = useState<MapView | null>(null);
  const [pinSource, setPinSource] = useState<"" | PinSource>("");
  // The lookup line the hand pin was placed for; the server takes a hand pin only for that same address.
  const [pinLine, setPinLine] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const wrapper = useRef<HTMLDivElement>(null);
  // A pin whose source is known already matches its address; only a change of address asks again.
  const lastLine = useRef<string>(hasPin && storedSource !== null ? addressKey(site) : "");
  // Set when the person moves the map; an answer to a lookup asked before that move doesn't override it.
  const movedSinceLookup = useRef(false);
  const lookup = useFetcher<typeof geocodeAction>();
  const { submit } = lookup;
  const handledAnswer = useRef<typeof lookup.data>(undefined);

  const currentAddress = useCallback((): JobAddressColumns | null => {
    const form = wrapper.current?.closest("form");
    return form === null || form === undefined ? null : readAddress(form);
  }, []);

  const lookUp = useCallback(() => {
    const address = currentAddress();
    if (address === null) return;
    const line = geocodeLine(address);
    if (line === null || normalizeLine(line) === lastLine.current) return;
    lastLine.current = normalizeLine(line);
    movedSinceLookup.current = false;
    const body = new FormData();
    for (const key of ADDRESS_KEYS) body.set(key, address[key] ?? "");
    // The lookup changes nothing, so the page isn't reloaded after it: the answer would wait for that reload, and on
    // 26 Dec 2026 one never came back and the map stayed on "Finding the address on the map…".
    void submit(body, { method: "post", action: "/api/geocode", defaultShouldRevalidate: false });
  }, [submit, currentAddress]);

  // Ticking the box (or opening a form with it ticked and a pin of unknown source) looks the address up.
  useEffect(() => {
    if (onMap) lookUp();
  }, [onMap, lookUp]);

  // Checked after every render and acted on once per answer: an effect that watches only `lookup.data` was sometimes
  // skipped on the dev server (26 Dec 2026, New lead's address lookup).
  useEffect(() => {
    const answer = lookup.data;
    if (answer === undefined || answer === handledAnswer.current) return;
    handledAnswer.current = answer;
    if (!("status" in answer)) return;
    if (answer.status === "found") {
      // The person moved the map while this answer was on its way: their pin stands.
      if (movedSinceLookup.current) return;
      setTarget({ lat: answer.lat, lng: answer.lng, zoom: PIN_ZOOM });
      setPinSource("address");
      setNote(`Pin at ${answer.matched}. Drag the map if it's off.`);
    } else {
      setNote(LOOKUP_NOTES[answer.status]);
    }
  });
  // The picker is browser-only (MapPicker.client): render it once the page runs in the browser.
  const [inBrowser, setInBrowser] = useState(false);
  useEffect(() => {
    setInBrowser(true);
  }, []);
  // Until the picker reports its center (it loads separately), the job keeps the pin it already has, so saving
  // early never drops it; with no pin at all the server refuses a ticked box (jobSiteSchema).
  const pin = center ?? (site.site_lat !== null && site.site_lng !== null ? { lat: site.site_lat, lng: site.site_lng } : null);
  const start: MapView =
    target ??
    (site.site_lat !== null && site.site_lng !== null ? { lat: site.site_lat, lng: site.site_lng, zoom: PIN_ZOOM } : (companyView ?? UNSET_VIEW));

  return (
    <div
      ref={wrapper}
      className="flex flex-col gap-4"
      onChange={(event) => {
        // A different address gives up a pin placed or found for the old one (the server checks this too).
        if (!(event.target instanceof HTMLInputElement) || !(ADDRESS_KEYS as readonly string[]).includes(event.target.name)) return;
        const address = currentAddress();
        if (address === null || pinSource === "") return;
        const pinnedFor = pinSource === "hand" ? normalizeLine(pinLine) : lastLine.current;
        if (addressKey(address) !== pinnedFor) {
          setPinSource("");
          setNote(null);
        }
      }}
      onBlur={(event) => {
        // Leaving an address field (not the box or the map) with the box ticked looks the address up.
        if (onMap && event.target instanceof HTMLInputElement && (ADDRESS_KEYS as readonly string[]).includes(event.target.name)) lookUp();
      }}
    >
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
              <PickerErrorBoundary>
                <Suspense fallback={null}>
                  <MapPicker
                    initial={start}
                    onViewChange={setCenter}
                    onMovedByHand={() => {
                      movedSinceLookup.current = true;
                      const address = currentAddress();
                      setPinLine(address === null ? "" : (geocodeLine(address) ?? ""));
                      setPinSource("hand");
                      setNote(null);
                    }}
                  />
                </Suspense>
              </PickerErrorBoundary>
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
          <p role="status" className="m-0 text-sm text-ink-muted">
            {lookup.state !== "idle"
              ? "Finding the address on the map…"
              : (note ??
                (pinSource === "hand" || (pinSource === "" && hasPin && storedSource === "hand")
                  ? "Pin placed by hand."
                  : "The pin follows the address. Drag the map to move it."))}
          </p>
        </>
      )}
      <input type="hidden" name="on_map" value={onMap ? "on" : ""} />
      <input type="hidden" name="lat" value={onMap && pin !== null ? pin.lat : ""} />
      <input type="hidden" name="lng" value={onMap && pin !== null ? pin.lng : ""} />
      <input type="hidden" name="pin_source" value={onMap ? pinSource : ""} />
      <input type="hidden" name="pin_line" value={onMap && pinSource === "hand" ? pinLine : ""} />
    </div>
  );
}
