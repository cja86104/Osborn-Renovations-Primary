import "leaflet/dist/leaflet.css";
import * as Leaflet from "leaflet";
import { leafletLayer } from "protomaps-leaflet";
import { jobStatusLabel, jobStatusTone, toneColor } from "~/lib/jobs";
import type { MapJob } from "~/lib/job-site";
import { accentColor, pageBrand } from "~/lib/map/accent-color";
import { flatMapLabelRules, flatMapPaintRules, OPENFREEMAP_TILEJSON, tileTemplateFrom } from "~/lib/map/flat-map";
import type { MapView } from "~/lib/map/map-view";
import { ATTRIBUTION, mapColors } from "~/lib/map/style";

/**
 * Mounts a flat (2D canvas) map of OpenFreeMap data in our colors: Leaflet + protomaps-leaflet. Used by the
 * job map when WebGL2 is missing and by the settings map-location picker. Client-only. Tile problems are
 * reported once to the console and never thrown. Call `dispose` on unmount.
 */
export function mountFlatMap(
  element: HTMLElement,
  view: MapView,
  options: { marker: boolean },
): { map: Leaflet.Map; dispose: () => void } {
  // protomaps-leaflet reads Leaflet from the global `L` rather than importing it.
  Object.assign(globalThis, { L: Leaflet });

  const map = Leaflet.map(element, {
    center: [view.lat, view.lng],
    zoom: Math.round(view.zoom),
    attributionControl: true,
    zoomControl: false,
  });
  map.attributionControl.setPrefix(false);
  // Top right, clear of overlay text in the top left.
  Leaflet.control.zoom({ position: "topright" }).addTo(map);

  if (options.marker) {
    const accent = accentColor();
    Leaflet.circleMarker([view.lat, view.lng], {
      radius: 9,
      color: accent,
      weight: 2,
      fillColor: accent,
      fillOpacity: 0.55,
    }).addTo(map);
  }

  const colors = mapColors(pageBrand());
  let disposed = false;
  fetch(OPENFREEMAP_TILEJSON)
    .then((response) => response.json())
    .then((json: unknown) => {
      if (disposed) return;
      const layer = leafletLayer({
        url: tileTemplateFrom(json),
        paintRules: flatMapPaintRules(colors),
        labelRules: flatMapLabelRules(colors),
        backgroundColor: colors.background,
        maxDataZoom: 14,
        attribution: ATTRIBUTION,
      });
      if (!(layer instanceof Leaflet.GridLayer)) throw new Error("protomaps-leaflet did not return a Leaflet layer");
      map.addLayer(layer);
    })
    .catch((error: unknown) => {
      console.warn("Flat map could not load its tiles:", error instanceof Error ? error.message : String(error));
    });

  return {
    map,
    dispose: () => {
      disposed = true;
      map.remove();
    },
  };
}

/**
 * Draws each job as a status-colored pin with a callout button (name and status, as on the 3D map) and returns a
 * function that removes them. Text goes in through textContent, never as markup.
 */
export function drawFlatJobs(map: Leaflet.Map, jobs: readonly MapJob[], onSelect: (jobId: string) => void): () => void {
  const accent = accentColor();
  const layer = Leaflet.layerGroup().addTo(map);
  for (const job of jobs) {
    const color = toneColor(jobStatusTone(job.status), accent);
    Leaflet.circleMarker([job.lat, job.lng], { radius: 7, color, weight: 2, fillColor: color, fillOpacity: 0.8 })
      .on("click", () => {
        onSelect(job.id);
      })
      .addTo(layer);
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.jobId = job.id;
    button.setAttribute("aria-label", `${job.name}, ${jobStatusLabel(job.status)}`);
    button.className =
      "flex max-w-56 cursor-pointer flex-col items-start border border-accent bg-(--cc-deep)/92 px-2.5 py-1 text-left text-ink";
    const name = document.createElement("span");
    name.className = "w-full truncate font-heading text-[15px] leading-tight";
    name.textContent = job.name;
    const status = document.createElement("span");
    status.className = "hud text-[10px] text-ink-muted";
    status.textContent = jobStatusLabel(job.status);
    button.append(name, status);
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      onSelect(job.id);
    });
    Leaflet.marker([job.lat, job.lng], {
      icon: Leaflet.divIcon({ html: button, className: "", iconSize: undefined, iconAnchor: [-12, 40] }),
      keyboard: false,
      // Callouts of nearby jobs can overlap; the one under the pointer comes to the front.
      riseOnHover: true,
    }).addTo(layer);
  }
  return () => {
    layer.remove();
  };
}
