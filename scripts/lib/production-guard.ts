/** The production Supabase project ref. Tooling and tests in this repo must never target it. */
export const PRODUCTION_PROJECT_REF = "cggyplbjclillyggwuts";

export function assertNotProduction(value: string, label: string): void {
  if (value.trim() === "") {
    throw new Error(`${label} is empty. Set it in .env (Osborn Testing project).`);
  }
  if (value.toLowerCase().includes(PRODUCTION_PROJECT_REF)) {
    throw new Error(`${label} points at the production project (${PRODUCTION_PROJECT_REF}). Refusing.`);
  }
}
