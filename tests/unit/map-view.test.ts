import { describe, expect, it } from "vitest";
import { parseMapView } from "~/lib/map/map-view";

describe("parseMapView", () => {
  it("returns null when the map location has not been set", () => {
    expect(parseMapView({ map_center_lat: null, map_center_lng: null, map_zoom: null })).toBeNull();
  });

  it("returns the view when all three values are set", () => {
    expect(parseMapView({ map_center_lat: 40.2015, map_center_lng: -77.1889, map_zoom: 11 })).toEqual({
      lat: 40.2015,
      lng: -77.1889,
      zoom: 11,
    });
  });

  it("accepts numeric strings as Postgres numeric values may arrive", () => {
    expect(parseMapView({ map_center_lat: "40.201500", map_center_lng: "-77.188900", map_zoom: "11.00" })).toEqual({
      lat: 40.2015,
      lng: -77.1889,
      zoom: 11,
    });
  });

  it("returns null when only some values are set", () => {
    expect(parseMapView({ map_center_lat: 40.2015, map_center_lng: null, map_zoom: 11 })).toBeNull();
  });

  it("rejects a latitude outside -90..90", () => {
    expect(() => parseMapView({ map_center_lat: 91, map_center_lng: -77.1889, map_zoom: 11 })).toThrow();
  });
});
