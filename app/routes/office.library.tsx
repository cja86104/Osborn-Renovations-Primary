import { useRef, useState } from "react";
import {
  data,
  Form,
  Link,
  type ShouldRevalidateFunctionArgs,
  useActionData,
  useNavigation,
  useSubmit,
} from "react-router";
import { z } from "zod";
import { AssemblyForm } from "~/components/library/AssemblyForm";
import { CostCodeForm } from "~/components/library/CostCodeForm";
import { ItemForm, KIND_LABELS } from "~/components/library/ItemForm";
import { LibraryList, type LibraryRow } from "~/components/library/LibraryList";
import { FormMessage } from "~/components/shell/AuthFrame";
import { EmptyState } from "~/components/shell/PageHeader";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
} from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import { ScrollIndicator } from "~/components/ui/scroll-indicator";
import { requireArea } from "~/lib/auth/area-guard.server";
import { roleLabel } from "~/lib/auth/roles";
import { getCompanySettings } from "~/lib/company.server";
import type {
  CostCode,
  LibraryAssembly,
  LibraryItem,
  LibraryPage,
} from "~/lib/cost-library";
import {
  assemblySchema,
  costCodeSchema,
  costItemSchema,
  currentLaborRates,
  deleteTemplate,
  itemNamesById,
  LibraryError,
  listAllCostCodes,
  listLibrary,
  listTemplates,
  saveAssembly,
  saveCostCode,
  saveCostItem,
  setAssemblyArchived,
  setCostCodeArchived,
  setCostItemArchived,
} from "~/lib/cost-library.server";
import { ITEM_KINDS, UNIT_LABELS } from "~/lib/estimate-math";
import { EstimateError, renameTemplate } from "~/lib/estimates.server";
import { formatCents } from "~/lib/money";
import { usePageRunning } from "~/lib/page-running";
import { cn } from "~/lib/utils";
import type { Route } from "./+types/office.library";

/** Template changes always reload the list, refused ones too (a template someone else deleted leaves it). */
export function shouldRevalidate({ formData, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs) {
  const intent = formData?.get("intent");
  if (intent === "delete-template" || intent === "template") return true;
  return defaultShouldRevalidate;
}

export function meta() {
  return [{ title: "Cost library · Command Center" }];
}

const TABS = [
  { key: "items", label: "Items" },
  { key: "assemblies", label: "Assemblies" },
  { key: "templates", label: "Templates" },
  { key: "codes", label: "Cost codes" },
] as const;
type Tab = (typeof TABS)[number]["key"];

const paramsSchema = z.object({
  tab: z.enum(["items", "assemblies", "templates", "codes"]).catch("items"),
  q: z.string().max(200).catch(""),
  trade: z.string().max(120).catch(""),
  // Items only: filter by kind (spec §7).
  kind: z.enum(ITEM_KINDS).optional().catch(undefined),
  archived: z
    .literal("1")
    .optional()
    .catch(undefined)
    .transform((v) => v === "1"),
});

export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireArea(request, "office");
  const search = new URL(request.url).searchParams;
  const params = paramsSchema.parse({
    tab: search.get("tab") ?? undefined,
    q: search.get("q") ?? "",
    trade: search.get("trade") ?? "",
    kind: search.get("kind") ?? undefined,
    archived: search.get("archived") ?? undefined,
  });
  const filtered = params.q !== "" || params.trade !== "" || params.kind !== undefined || params.archived;
  const [library, picks, codes, templates, settings, laborRates, financial] =
    await Promise.all([
      listLibrary(session, {
        search: params.q,
        trade: params.trade,
        kind: params.tab === "items" ? params.kind : undefined,
        archived: params.archived,
      }),
      // The pick lists (an assembly's items) need every current item, whatever the screen is filtered to.
      filtered ? listLibrary(session) : null,
      listAllCostCodes(session),
      params.tab === "templates" ? listTemplates(session) : Promise.resolve([]),
      getCompanySettings(session),
      currentLaborRates(session),
      session.supabase
        .from("company_financial_settings")
        .select("default_markup_bps")
        .maybeSingle(),
    ]);
  if (financial.error !== null) throw financial.error;
  const pickItems = (picks ?? library).items.rows;
  // Name every item an assembly holds, archived ones and ones past the listed page included.
  const known = new Map(
    [...library.items.rows, ...pickItems].map((i) => [i.id, i.name]),
  );
  const missing = library.assemblies.rows
    .flatMap((a) => a.items.map((it) => it.costItemId))
    .filter((id) => !known.has(id));
  for (const [id, name] of await itemNamesById(session, missing))
    known.set(id, name);
  return data(
    {
      params,
      library,
      pickItems,
      itemNames: Object.fromEntries(known),
      codes,
      templates,
      trades: settings.trades,
      laborRates,
      defaultMarkupBps: financial.data?.default_markup_bps ?? null,
    },
    { headers: session.headers },
  );
}

const idField = z.uuid({
  error: "That row no longer exists. Reload the page.",
});
const intentSchema = z.discriminatedUnion("intent", [
  z.object({ intent: z.literal("code"), id: idField.optional() }),
  z.object({ intent: z.literal("item"), id: idField.optional() }),
  z.object({ intent: z.literal("assembly"), id: idField.optional() }),
  z.object({
    intent: z.literal("archive"),
    what: z.enum(["item", "assembly", "code"]),
    id: idField,
  }),
  z.object({
    intent: z.literal("restore"),
    what: z.enum(["item", "assembly", "code"]),
    id: idField,
  }),
  z.object({ intent: z.literal("delete-template"), id: idField }),
  z.object({
    intent: z.literal("template"),
    id: idField,
    name: z.string(),
    trade: z.string().optional(),
  }),
]);

/** Which form a result belongs to: "add-<kind>" for an add, else the row's id. */
type Result = { target: string; ok?: string; error?: string };

export async function action({ request }: Route.ActionArgs) {
  const session = await requireArea(request, "office");
  const formData = await request.formData();
  const form = Object.fromEntries(formData);
  const reply = (result: Result, status = 200) =>
    data(result, { status, headers: session.headers });
  const parsed = intentSchema.safeParse(form);
  const rowId = typeof form.id === "string" && form.id !== "" ? form.id : null;
  // Every template answer shows above the Templates list, refusals included (final review I-5).
  const target =
    form.intent === "delete-template" || form.intent === "template"
      ? "templates"
      : (rowId ??
        (typeof form.intent === "string" ? `add-${form.intent}` : "list"));
  if (!parsed.success)
    return reply(
      { target, error: parsed.error.issues[0]?.message ?? "Check the form." },
      400,
    );
  const input = parsed.data;
  const firstIssue = (issues: { message: string }[]) =>
    issues[0]?.message ?? "Check the form.";
  try {
    switch (input.intent) {
      case "code": {
        const fields = costCodeSchema.safeParse(form);
        if (!fields.success)
          return reply({ target, error: firstIssue(fields.error.issues) }, 400);
        await saveCostCode(session, input.id ?? null, fields.data);
        return reply({
          target,
          ok: input.id === undefined ? `${fields.data.code} added.` : "Saved.",
        });
      }
      case "item": {
        const fields = costItemSchema.safeParse(form);
        if (!fields.success)
          return reply({ target, error: firstIssue(fields.error.issues) }, 400);
        await saveCostItem(session, input.id ?? null, fields.data);
        return reply({
          target,
          ok: input.id === undefined ? `${fields.data.name} added.` : "Saved.",
        });
      }
      case "assembly": {
        const itemIds = formData.getAll("itemId");
        const quantities = formData.getAll("quantity");
        const fields = assemblySchema.safeParse({
          ...form,
          items: itemIds.map((costItemId, i) => ({
            costItemId,
            quantity: quantities[i] ?? "",
          })),
        });
        if (!fields.success)
          return reply({ target, error: firstIssue(fields.error.issues) }, 400);
        await saveAssembly(session, input.id ?? null, fields.data);
        return reply({
          target,
          ok: input.id === undefined ? `${fields.data.name} added.` : "Saved.",
        });
      }
      case "archive":
      case "restore": {
        const archived = input.intent === "archive";
        if (input.what === "item")
          await setCostItemArchived(session, input.id, archived);
        else if (input.what === "assembly")
          await setAssemblyArchived(session, input.id, archived);
        else await setCostCodeArchived(session, input.id, archived);
        return reply({
          target: input.id,
          ok: archived ? "Archived." : "Restored.",
        });
      }
      case "delete-template":
        await deleteTemplate(session, input.id);
        return reply({ target: "templates", ok: "Template deleted." });
      case "template":
        await renameTemplate(session, input.id, input.name, input.trade ?? "");
        return reply({ target: "templates", ok: "Template saved." });
    }
  } catch (error) {
    if (error instanceof LibraryError || error instanceof EstimateError)
      return reply({ target, error: error.message }, 409);
    throw error;
  }
}

/** "25%" for a stored markup; "default" when the item uses the company's. */
const markupText = (bps: number | null) =>
  bps === null
    ? "default"
    : `${bps % 100 === 0 ? String(bps / 100) : (bps / 100).toFixed(2)}%`;

function Truncated({ page }: { page: LibraryPage<unknown> }) {
  if (!page.truncated) return null;
  return (
    <p className="m-0 text-[13px] text-ink-muted">
      Showing {page.rows.length.toLocaleString("en-US")} of{" "}
      {page.total.toLocaleString("en-US")}. Narrow your search to see the rest.
    </p>
  );
}

export default function CostLibrary({ loaderData }: Route.ComponentProps) {
  const {
    params,
    library,
    pickItems,
    itemNames,
    codes,
    templates,
    trades,
    laborRates,
    defaultMarkupBps,
  } = loaderData;
  const tab: Tab = params.tab;
  const result = useActionData<typeof action>();
  const navigation = useNavigation();
  const submit = useSubmit();
  const busy = navigation.state !== "idle";
  const tradeStrip = useRef<HTMLElement>(null);
  // The kind and Show archived load the list when changed, which only the page's code can do.
  const running = usePageRunning();
  const [adding, setAdding] = useState(
    result?.target ===
      `add-${tab === "codes" ? "code" : tab === "assemblies" ? "assembly" : "item"}` &&
      result.error !== undefined,
  );
  const [editing, setEditing] = useState<string | null>(null);
  // A saved add or edit closes its form; a refused one stays open with its message (as Trade partners does).
  const [seen, setSeen] = useState(result);
  if (result !== seen) {
    setSeen(result);
    if (result?.ok !== undefined && result.target.startsWith("add-"))
      setAdding(false);
    if (result?.ok !== undefined && result.target === editing) setEditing(null);
  }
  const errorFor = (target: string) =>
    result?.target === target ? result.error : undefined;
  const messageFor = (target: string) =>
    result?.target !== target ? null : result.error !== undefined ? (
      <FormMessage tone="error">{result.error}</FormMessage>
    ) : result.ok !== undefined ? (
      <FormMessage tone="info">{result.ok}</FormMessage>
    ) : null;
  const codeById = new Map(codes.map((c) => [c.id, c]));
  const codeText = (id: string) => codeById.get(id)?.code ?? "";
  const linkFor = (
    change: Partial<{ tab: Tab; trade: string; q: string; archived: boolean }>,
  ) => {
    const next = new URLSearchParams();
    const merged = {
      tab,
      trade: params.trade,
      q: params.q,
      archived: params.archived,
      ...change,
    };
    if (merged.tab !== "items") next.set("tab", merged.tab);
    if (merged.q !== "") next.set("q", merged.q);
    if (merged.trade !== "") next.set("trade", merged.trade);
    if (merged.tab === "items" && params.kind !== undefined)
      next.set("kind", params.kind);
    if (merged.archived) next.set("archived", "1");
    const text = next.toString();
    return text === "" ? "?" : `?${text}`;
  };
  const openAdd = () => {
    setEditing(null);
    setAdding(true);
  };
  const openEdit = (id: string) => {
    setAdding(false);
    setEditing(id);
  };
  const itemChoices = (keep: readonly string[]) => {
    const current = pickItems.map((i) => ({
      id: i.id,
      name: i.name,
      unitLabel: UNIT_LABELS[i.unit],
      archived: false,
    }));
    const extra = keep
      .filter((id) => !pickItems.some((i) => i.id === id))
      .map((id) => ({
        id,
        name: itemNames[id] ?? "Item",
        unitLabel: "",
        archived: true,
      }));
    return [...current, ...extra];
  };

  const itemRow = (i: LibraryItem): LibraryRow => ({
    id: i.id,
    name: i.name,
    archived: i.archivedAt !== null,
    meta: [KIND_LABELS[i.kind], i.trade, codeText(i.costCodeId)]
      .filter((p) => p !== null && p !== "")
      .join(" · "),
    amount:
      i.laborRole !== null
        ? `${roleLabel(i.laborRole)} rate`
        : formatCents(i.unitCostCents),
    amountNote: `per ${UNIT_LABELS[i.unit]} · ${markupText(i.markupBps)}`,
  });
  const assemblyRow = (a: LibraryAssembly): LibraryRow => ({
    id: a.id,
    name: a.name,
    archived: a.archivedAt !== null,
    meta: [
      `per ${UNIT_LABELS[a.unit]}`,
      a.items.length === 1 ? "1 item" : `${String(a.items.length)} items`,
      a.trade,
    ]
      .filter((p) => p !== null)
      .join(" · "),
  });
  const codeRow = (c: CostCode): LibraryRow => ({
    id: c.id,
    name: `${c.code} · ${c.name}`,
    archived: c.archivedAt !== null,
    // What goes in it (0036), when written.
    meta: c.description ?? "Cost code",
  });

  const addLabel =
    tab === "codes"
      ? "Add cost code"
      : tab === "assemblies"
        ? "Add assembly"
        : "Add item";
  const addTarget =
    tab === "codes"
      ? "add-code"
      : tab === "assemblies"
        ? "add-assembly"
        : "add-item";
  const hasCodes = codes.some((c) => c.archivedAt === null);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line pb-3">
        <h1 className="m-0 font-heading text-3xl font-normal italic lg:text-4xl">
          Cost library
        </h1>
        <span className="text-[14px] text-ink-muted">
          Your own costs. Estimates copy them in when a line is added.
        </span>
      </div>

      <nav
        aria-label="Library sections"
        className="grid grid-cols-4 border-b border-line"
      >
        {TABS.map((t) => (
          <Link
            key={t.key}
            to={linkFor({ tab: t.key })}
            aria-current={t.key === tab ? "page" : undefined}
            onClick={() => {
              setAdding(false);
              setEditing(null);
            }}
            className={cn(
              "flex min-h-12 items-center justify-center text-center text-[14px]",
              t.key === tab
                ? "border-b-2 border-accent font-semibold text-ink"
                : "text-ink-muted hover:text-ink",
            )}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {tab !== "templates" && (
        <div className="flex flex-col gap-2">
          <Form method="get" role="search" className="flex flex-wrap gap-2">
            {tab !== "items" && <input type="hidden" name="tab" value={tab} />}
            {params.trade !== "" && (
              <input type="hidden" name="trade" value={params.trade} />
            )}
            {params.archived && (
              <input type="hidden" name="archived" value="1" />
            )}
            <label htmlFor="library-search" className="sr-only">
              Search the library
            </label>
            <Input
              id="library-search"
              name="q"
              type="search"
              defaultValue={params.q}
              placeholder="Search name, code or description"
              className="min-w-0 flex-1"
            />
            {tab === "items" && (
              <>
                <label htmlFor="library-kind" className="sr-only">
                  Kind
                </label>
                <select
                  id="library-kind"
                  name="kind"
                  defaultValue={params.kind ?? ""}
                  disabled={!running}
                  onChange={(e) => {
                    e.currentTarget.form?.requestSubmit();
                  }}
                  className="order-last h-11 basis-full rounded-md border border-line-strong bg-surface px-2 text-[15px] text-ink sm:order-none sm:basis-36"
                >
                  <option value="">All kinds</option>
                  {ITEM_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {KIND_LABELS[k]}
                    </option>
                  ))}
                </select>
              </>
            )}
            <Button type="submit" variant="secondary">
              Search
            </Button>
          </Form>
          {tab !== "codes" && trades.length > 0 && (
            <div className="flex flex-col gap-1">
              <nav
                ref={tradeStrip}
                aria-label="Trades"
                className="flex gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                <Link
                  to={linkFor({ trade: "" })}
                  aria-current={params.trade === "" ? "page" : undefined}
                  className={cn(
                    "inline-flex min-h-10 shrink-0 items-center border px-3 text-[14px]",
                    params.trade === ""
                      ? "border-accent bg-accent/15 text-ink"
                      : "border-line text-ink-muted",
                  )}
                >
                  All trades
                </Link>
                {trades.map((t) => (
                  <Link
                    key={t}
                    to={linkFor({ trade: t })}
                    aria-current={params.trade === t ? "page" : undefined}
                    className={cn(
                      "inline-flex min-h-10 shrink-0 items-center border px-3 text-[14px]",
                      params.trade === t
                        ? "border-accent bg-accent/15 text-ink"
                        : "border-line text-ink-muted",
                    )}
                  >
                    {t}
                  </Link>
                ))}
              </nav>
              <ScrollIndicator target={tradeStrip} />
            </div>
          )}
          <div className="flex items-center justify-between gap-3">
            <span className="hud text-[11px] text-ink-muted">
              {tab === "items"
                ? `${library.items.total.toLocaleString("en-US")} ${library.items.total === 1 ? "item" : "items"}`
                : tab === "assemblies"
                  ? `${library.assemblies.total.toLocaleString("en-US")} ${library.assemblies.total === 1 ? "assembly" : "assemblies"}`
                  : `${library.costCodes.total.toLocaleString("en-US")} ${library.costCodes.total === 1 ? "code" : "codes"}`}
            </span>
            <label className="flex min-h-11 items-center gap-2 text-[14px] text-ink-muted">
              {/* Ticks at once and loads the list; the key matches it to the address again after back or forward. */}
              <input
                key={params.archived ? "archived" : "current"}
                type="checkbox"
                defaultChecked={params.archived}
                disabled={!running}
                onChange={(e) => {
                  void submit(
                    linkFor({ archived: e.target.checked }).replace(/^\?/, ""),
                    { method: "get" },
                  );
                }}
                className="size-5 accent-(--color-accent)"
              />
              Show archived
            </label>
          </div>
        </div>
      )}

      {tab !== "templates" && !adding && (
        <Button
          type="button"
          variant="accent"
          size="lg"
          className="panel-cut w-full sm:w-auto sm:self-start"
          disabled={tab === "items" && !hasCodes}
          onClick={openAdd}
        >
          {addLabel}
        </Button>
      )}

      {adding && tab !== "templates" && (
        <section
          aria-label={addLabel}
          className="panel-cut border border-line-strong bg-surface/90 p-4"
        >
          {tab === "codes" ? (
            <CostCodeForm
              code={null}
              busy={busy}
              error={errorFor(addTarget)}
              onCancel={() => {
                setAdding(false);
              }}
            />
          ) : tab === "assemblies" ? (
            <AssemblyForm
              assembly={null}
              items={itemChoices([])}
              trades={trades}
              busy={busy}
              error={errorFor(addTarget)}
              onCancel={() => {
                setAdding(false);
              }}
            />
          ) : (
            <ItemForm
              item={null}
              costCodes={codes}
              trades={trades}
              laborRates={laborRates}
              defaultMarkupBps={defaultMarkupBps}
              busy={busy}
              error={errorFor(addTarget)}
              onCancel={() => {
                setAdding(false);
              }}
            />
          )}
        </section>
      )}
      {!adding && result?.target === addTarget && result.ok !== undefined && (
        <FormMessage tone="info">{result.ok}</FormMessage>
      )}

      {tab === "items" &&
        (library.items.rows.length === 0 ? (
          <EmptyState
            title={
              params.archived
                ? "No archived items"
                : params.q !== "" || params.trade !== ""
                  ? "No items match"
                  : "No items yet"
            }
          >
            {params.archived || params.q !== "" || params.trade !== ""
              ? "Try another search or trade."
              : hasCodes
                ? "Add the materials, labor, subcontracts, equipment and fees you price jobs with."
                : "Start with your cost codes, then add the materials, labor and fees you price jobs with."}
          </EmptyState>
        ) : (
          <>
            <LibraryList
              rows={library.items.rows.map(itemRow)}
              what="item"
              busy={busy}
              editingId={editing}
              onEdit={openEdit}
              messageFor={messageFor}
              renderEdit={(id) => {
                const item =
                  library.items.rows.find((i) => i.id === id) ?? null;
                return (
                  <ItemForm
                    item={item}
                    costCodes={codes}
                    trades={trades}
                    laborRates={laborRates}
                    defaultMarkupBps={defaultMarkupBps}
                    busy={busy}
                    error={errorFor(id)}
                    onCancel={() => {
                      setEditing(null);
                    }}
                  />
                );
              }}
            />
            <Truncated page={library.items} />
          </>
        ))}

      {tab === "assemblies" &&
        (library.assemblies.rows.length === 0 ? (
          <EmptyState
            title={
              params.archived
                ? "No archived assemblies"
                : params.q !== "" || params.trade !== ""
                  ? "No assemblies match"
                  : "No assemblies yet"
            }
          >
            {params.archived || params.q !== "" || params.trade !== ""
              ? "Try another search or trade."
              : "Bundle items you always price together, like a tub-to-shower conversion, and add them to an estimate in one step."}
          </EmptyState>
        ) : (
          <>
            <LibraryList
              rows={library.assemblies.rows.map(assemblyRow)}
              what="assembly"
              busy={busy}
              editingId={editing}
              onEdit={openEdit}
              messageFor={messageFor}
              renderEdit={(id) => {
                const assembly =
                  library.assemblies.rows.find((a) => a.id === id) ?? null;
                return (
                  <AssemblyForm
                    assembly={assembly}
                    items={itemChoices(
                      assembly?.items.map((it) => it.costItemId) ?? [],
                    )}
                    trades={trades}
                    busy={busy}
                    error={errorFor(id)}
                    onCancel={() => {
                      setEditing(null);
                    }}
                  />
                );
              }}
            />
            <Truncated page={library.assemblies} />
          </>
        ))}

      {tab === "codes" &&
        (library.costCodes.rows.length === 0 ? (
          <EmptyState
            title={
              params.archived
                ? "No archived cost codes"
                : params.q !== ""
                  ? "No cost codes match"
                  : "No cost codes yet"
            }
          >
            {params.archived || params.q !== ""
              ? "Try another search."
              : "Every item carries a cost code, so job costing can compare estimate and actual by code."}
          </EmptyState>
        ) : (
          <>
            <LibraryList
              rows={library.costCodes.rows.map(codeRow)}
              what="code"
              busy={busy}
              editingId={editing}
              onEdit={openEdit}
              messageFor={messageFor}
              renderEdit={(id) => (
                <CostCodeForm
                  code={library.costCodes.rows.find((c) => c.id === id) ?? null}
                  busy={busy}
                  error={errorFor(id)}
                  onCancel={() => {
                    setEditing(null);
                  }}
                />
              )}
            />
            <Truncated page={library.costCodes} />
          </>
        ))}

      {tab === "templates" && (
        <>
          {messageFor("templates")}
          {templates.length === 0 ? (
            <EmptyState title="No templates yet">
              Save an estimate as a template from its Versions to start the next
              one from it.
            </EmptyState>
          ) : (
            <ul className="m-0 list-none border-t border-line p-0">
              {templates.map((t) => (
                <TemplateRow key={t.id} template={t} trades={trades} busy={busy} />
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

/** One template: its name and trade, Edit (name and trade; the sections stay) and Delete, which asks first. */
function TemplateRow({
  template,
  trades,
  busy,
}: {
  template: { id: string; name: string; trade: string | null };
  trades: string[];
  busy: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const result = useActionData<typeof action>();
  // A saved edit closes the form; a refused one stays open (its message shows above the list).
  const [seen, setSeen] = useState(result);
  if (result !== seen) {
    setSeen(result);
    if (result?.target === "templates" && result.ok !== undefined) setEditing(false);
  }
  const id = `template-${template.id}`;
  if (editing)
    return (
      <li className="border-b border-line px-1 py-3">
        <Form method="post" preventScrollReset className="flex flex-col gap-2">
          <input type="hidden" name="intent" value="template" />
          <input type="hidden" name="id" value={template.id} />
          <label htmlFor={`${id}-name`} className="hud text-[11px] text-ink-muted">
            Template name
          </label>
          <Input id={`${id}-name`} name="name" defaultValue={template.name} required autoComplete="off" />
          <label htmlFor={`${id}-trade`} className="hud text-[11px] text-ink-muted">
            Trade
          </label>
          <select
            id={`${id}-trade`}
            name="trade"
            defaultValue={template.trade ?? ""}
            className="h-11 w-full rounded-md border border-line-strong bg-surface px-3 text-base text-ink"
          >
            <option value="">Any trade</option>
            {/* A trade taken off the company's list since stays choosable for this template (require_company_trade). */}
            {[...trades, ...(template.trade !== null && !trades.includes(template.trade) ? [template.trade] : [])].map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <p className="m-0 text-[13px] text-ink-muted">
            The sections and lines stay as saved. To change them, start an estimate from the template and save it again.
          </p>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setEditing(false);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" variant="accent" disabled={busy}>
              Save template
            </Button>
          </div>
        </Form>
      </li>
    );
  return (
    <li className="flex items-center gap-2 border-b border-line px-1 py-2.5">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-[15px] font-semibold [overflow-wrap:anywhere]">{template.name}</span>
        <span className="text-[13px] text-ink-muted">{template.trade ?? "Any trade"}</span>
      </div>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        aria-label={`Edit ${template.name}`}
        disabled={busy}
        onClick={() => {
          setEditing(true);
        }}
      >
        Edit
      </Button>
      <Dialog>
        <DialogTrigger asChild>
          <Button type="button" variant="ghost" size="sm" aria-label={`Delete ${template.name}`}>
            Delete
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogTitle>Delete {template.name}?</DialogTitle>
          <DialogDescription>
            The template goes for good. Estimates already started from it keep their own copy.
          </DialogDescription>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                Keep template
              </Button>
            </DialogClose>
            <Form method="post" preventScrollReset>
              <input type="hidden" name="intent" value="delete-template" />
              <input type="hidden" name="id" value={template.id} />
              <Button type="submit" variant="danger" disabled={busy}>
                Delete template
              </Button>
            </Form>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </li>
  );
}
