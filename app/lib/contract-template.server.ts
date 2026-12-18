/**
 * The company contract template (Phase 4, 0043; spec docs/superpowers/specs/2026-12-17-phase-4-contracts-design.md
 * §6): sections of the owner's own wording, any of which can ask for initials, kept as frozen versions. Postgres checks
 * the same limits (`contract_template_sections`); these give the form its messages.
 */
import { z } from "zod";
import type { ServerCtx } from "~/lib/auth/session.server";
import { charCount } from "~/lib/jobs";

export const TEMPLATE_MAX_SECTIONS = 40;
export const TEMPLATE_TITLE_MAX = 120;
export const TEMPLATE_TEXT_MAX = 20000;

export type TemplateSection = { key: string; title: string; text: string; initial: boolean };
export type ContractTemplate = {
  /** null before the first save: the sections then come from the old contract boilerplate. */
  number: number | null;
  sections: TemplateSection[];
  savedAt: string | null;
  savedBy: string | null;
};

const sectionInput = z.object({
  key: z.uuid().nullable(),
  title: z.string(),
  text: z.string(),
  initial: z.boolean(),
});
const tidy = (s: string) => s.replace(/\r\n?/g, "\n").trim();
const ARRIVAL = "The template didn't arrive. Reload the page and try again.";

/** The editor posts its sections as JSON in `sections`. */
export const contractTemplateSchema = z
  .object({ sections: z.string() })
  .transform((v, ctx) => {
    let raw: unknown;
    try {
      raw = JSON.parse(v.sections);
    } catch {
      ctx.addIssue({ code: "custom", message: ARRIVAL });
      return z.NEVER;
    }
    const parsed = z.array(sectionInput).safeParse(raw);
    if (!parsed.success) {
      ctx.addIssue({ code: "custom", message: ARRIVAL });
      return z.NEVER;
    }
    return parsed.data.map((s) => ({ key: s.key, title: tidy(s.title), text: tidy(s.text), initial: s.initial }));
  })
  .superRefine((sections, ctx) => {
    if (sections.length === 0) ctx.addIssue({ code: "custom", message: "Add at least one section." });
    else if (sections.length > TEMPLATE_MAX_SECTIONS) ctx.addIssue({ code: "custom", message: `Use ${String(TEMPLATE_MAX_SECTIONS)} sections or fewer.` });
    sections.forEach((s, i) => {
      const n = String(i + 1);
      if (s.title === "") ctx.addIssue({ code: "custom", message: `Section ${n} needs a title.` });
      else if (charCount(s.title) > TEMPLATE_TITLE_MAX) ctx.addIssue({ code: "custom", message: `Section ${n}: use a title of 120 characters or fewer.` });
      if (s.text === "") ctx.addIssue({ code: "custom", message: `Section ${n} needs its text.` });
      else if (charCount(s.text) > TEMPLATE_TEXT_MAX) ctx.addIssue({ code: "custom", message: `Section ${n}: use 20,000 characters or fewer.` });
    });
  });
export type ContractTemplateInput = z.infer<typeof contractTemplateSchema>;

export class ContractTemplateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ContractTemplateError";
  }
}

function sectionsOf(raw: unknown): TemplateSection[] {
  const parsed = z.array(z.object({ key: z.string(), title: z.string(), text: z.string(), initial: z.boolean() })).safeParse(raw);
  if (!parsed.success) throw new Error("The contract template is not in the expected shape.");
  return parsed.data;
}

/** The template as it stands (current_contract_template): owner and office. */
export async function loadContractTemplate(ctx: ServerCtx): Promise<ContractTemplate> {
  const { data, error } = await ctx.supabase.rpc("current_contract_template");
  if (error !== null) throw error;
  const t = z
    .object({ number: z.number().int().nullable(), sections: z.unknown(), saved_at: z.string().nullable(), saved_by: z.string().nullable() })
    .parse(data);
  return { number: t.number, sections: sectionsOf(t.sections), savedAt: t.saved_at, savedBy: t.saved_by };
}

/**
 * Saves the template as a new version (owner only, save_contract_template) and returns its number; an unchanged
 * template returns the latest. Reads the version back: success only when it holds what was sent.
 */
export async function saveContractTemplate(ctx: ServerCtx, sections: ContractTemplateInput): Promise<number> {
  const { data, error } = await ctx.supabase.rpc("save_contract_template", { p_sections: sections });
  if (error !== null) {
    if (error.code === "22023" || error.code === "42501") throw new ContractTemplateError(error.message);
    throw error;
  }
  const saved = await ctx.supabase.from("contract_template_versions").select("sections").eq("number", data).maybeSingle();
  if (saved.error !== null) throw saved.error;
  const stored = saved.data === null ? null : sectionsOf(saved.data.sections);
  const matches =
    stored !== null &&
    stored.length === sections.length &&
    stored.every((s, i) => {
      const sent = sections[i];
      return sent !== undefined && s.title === sent.title && s.text === sent.text && s.initial === sent.initial && (sent.key === null || s.key === sent.key);
    });
  if (!matches) throw new ContractTemplateError("Nothing was saved. Reload the page and try again.");
  return data;
}
