import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { fileURLToPath } from "node:url";

const CLI_ENTRY = fileURLToPath(new URL("../../node_modules/supabase/dist/supabase.js", import.meta.url));

/** Runs the project's pinned Supabase CLI through Node directly: no shell, so arguments are passed verbatim on every OS. */
export function runSupabase(args: string[], capture: boolean): SpawnSyncReturns<string> {
  return spawnSync(process.execPath, [CLI_ENTRY, ...args], {
    stdio: capture ? ["inherit", "pipe", "inherit"] : "inherit",
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
}
