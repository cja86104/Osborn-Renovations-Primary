import { Form } from "react-router";
import { FormMessage } from "~/components/shell/AuthFrame";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import type { CostCode } from "~/lib/cost-library";
import { Field } from "./LibraryParts";

/** Add and Edit a cost code: a short code (up to 20 characters, unique ignoring A–Z case) and a name. */
export function CostCodeForm({
  code,
  busy,
  error,
  onCancel,
}: {
  code: CostCode | null;
  busy: boolean;
  error?: string;
  onCancel: () => void;
}) {
  const prefix = code === null ? "add-code" : `edit-code-${code.id}`;
  return (
    <Form method="post" preventScrollReset className="flex flex-col gap-4">
      <input type="hidden" name="intent" value="code" />
      {code !== null && <input type="hidden" name="id" value={code.id} />}
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-3">
        <Field id={`${prefix}-code`} label="Code" hint="For example 06-CAB">
          <Input
            id={`${prefix}-code`}
            name="code"
            required
            autoComplete="off"
            defaultValue={code?.code ?? ""}
          />
        </Field>
        <Field id={`${prefix}-name`} label="Name">
          <Input
            id={`${prefix}-name`}
            name="name"
            required
            autoComplete="off"
            defaultValue={code?.name ?? ""}
          />
        </Field>
      </div>
      {error !== undefined && <FormMessage tone="error">{error}</FormMessage>}
      <div className="flex gap-2">
        <Button
          type="button"
          variant="secondary"
          className="flex-1"
          onClick={onCancel}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          variant="accent"
          className="panel-cut flex-[2]"
          disabled={busy}
        >
          Save cost code
        </Button>
      </div>
    </Form>
  );
}
