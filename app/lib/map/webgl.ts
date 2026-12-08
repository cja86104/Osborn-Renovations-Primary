/** The parts of a canvas and its WebGL2 context the check needs (a real canvas satisfies this). */
type WebGLProbeCanvas = {
  getContext(contextId: "webgl2"): { getExtension(name: "WEBGL_lose_context"): { loseContext(): void } | null } | null;
};

/**
 * True when the browser can create a WebGL2 context — MapLibre 6 accepts nothing older. The probe context is
 * released straight away, because browsers (iOS Safari especially) cap how many can be open at once.
 */
export function hasWebGL(makeCanvas: () => WebGLProbeCanvas): boolean {
  try {
    const gl = makeCanvas().getContext("webgl2");
    if (gl === null) return false;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
}
