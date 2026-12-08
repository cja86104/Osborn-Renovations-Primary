/** True when the browser can create a WebGL context (MapLibre and the 3D layer need one). */
export function hasWebGL(doc: Document): boolean {
  const canvas = doc.createElement("canvas");
  try {
    return (canvas.getContext("webgl2") ?? canvas.getContext("webgl")) !== null;
  } catch {
    return false;
  }
}
