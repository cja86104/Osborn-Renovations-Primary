import { fileURLToPath } from "node:url";
import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [tailwindcss(), reactRouter()],
  resolve: {
    alias: { "~": fileURLToPath(new URL("./app", import.meta.url)) },
  },
  // The job map's packages (map + 3D) are only imported lazily, so the dev server would discover them mid-session and
  // re-bundle dependencies under a loaded page (two copies of React, "Invalid hook call"). Pre-bundle them. The
  // startup scan also misses the shell's own packages (toasts and the shadcn helpers), which the first page then finds
  // and reloads every open page for (16 Dec 2026: e2e failures in job-map, job-panel and people); list them too.
  optimizeDeps: {
    include: [
      "sonner",
      "radix-ui",
      "class-variance-authority",
      "clsx",
      "tailwind-merge",
      "maplibre-gl",
      "react-map-gl/maplibre",
      "three",
      "@react-three/fiber",
      "@react-three/drei",
      "react-three-map/maplibre",
      "leaflet",
      "protomaps-leaflet",
    ],
  },
});
