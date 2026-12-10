import { describe, expect, it } from "vitest";
import { scrollThumb } from "~/lib/scroll-thumb";

describe("scrollThumb", () => {
  it("has no bar when everything fits", () => {
    expect(scrollThumb({ scrollLeft: 0, scrollWidth: 390, clientWidth: 390 })).toBeNull();
    expect(scrollThumb({ scrollLeft: 0, scrollWidth: 391, clientWidth: 390 })).toBeNull();
    expect(scrollThumb({ scrollLeft: 0, scrollWidth: 0, clientWidth: 0 })).toBeNull();
  });

  it("sizes the thumb to the visible share and places it at the scroll position, in percent", () => {
    expect(scrollThumb({ scrollLeft: 0, scrollWidth: 600, clientWidth: 300 })).toEqual({ start: 0, size: 50 });
    expect(scrollThumb({ scrollLeft: 150, scrollWidth: 600, clientWidth: 300 })).toEqual({ start: 25, size: 50 });
    expect(scrollThumb({ scrollLeft: 300, scrollWidth: 600, clientWidth: 300 })).toEqual({ start: 50, size: 50 });
  });

  it("keeps the thumb inside the track when the page bounces past either end", () => {
    expect(scrollThumb({ scrollLeft: -40, scrollWidth: 600, clientWidth: 300 })).toEqual({ start: 0, size: 50 });
    expect(scrollThumb({ scrollLeft: 400, scrollWidth: 600, clientWidth: 300 })).toEqual({ start: 50, size: 50 });
  });
});
