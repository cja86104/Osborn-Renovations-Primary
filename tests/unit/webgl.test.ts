import { describe, expect, it } from "vitest";
import { hasWebGL } from "~/lib/map/webgl";

function probe(context: "webgl2" | "none") {
  const calls = { released: 0, asked: [] as string[] };
  const makeCanvas = () => ({
    getContext(contextId: "webgl2") {
      calls.asked.push(contextId);
      if (context === "none") return null;
      return {
        getExtension() {
          return {
            loseContext() {
              calls.released += 1;
            },
          };
        },
      };
    },
  });
  return { makeCanvas, calls };
}

describe("hasWebGL", () => {
  it("is true when WebGL2 is available, and releases the probe context", () => {
    const { makeCanvas, calls } = probe("webgl2");
    expect(hasWebGL(makeCanvas)).toBe(true);
    expect(calls.released).toBe(1);
  });

  it("asks only for WebGL2, which MapLibre 6 requires", () => {
    const { makeCanvas, calls } = probe("none");
    expect(hasWebGL(makeCanvas)).toBe(false);
    expect(calls.asked).toEqual(["webgl2"]);
  });
});
