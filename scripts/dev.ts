// `npm run dev`: the app on http://localhost:5173 against Osborn Testing (never production).
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { devEnvFrom } from "./lib/dev-env.ts";

const PORT = 5173;
const env = { ...process.env, ...devEnvFrom(process.env, PORT) };
const cli = fileURLToPath(new URL("../node_modules/@react-router/dev/bin.js", import.meta.url));
const child = spawn(process.execPath, [cli, "dev", "--port", String(PORT), "--strictPort", ...process.argv.slice(2)], {
  stdio: "inherit",
  env,
});
child.on("exit", (code) => process.exit(code ?? 1));
