import { describe, expect, it } from "vitest";
import { addStaffWith, PeopleError } from "~/lib/people.server";

// Add staff creates the login with the secret key first, then the database makes the staff member. A refusal or
// failure after the login exists must delete the login again, so no half-made account stays behind.
type Calls = { created: string[]; deleted: string[]; added: string[] };

function ports(overrides: { taken?: boolean; addError?: { code: string; message: string }; readBack?: boolean; deleteFails?: boolean } = {}) {
  const calls: Calls = { created: [], deleted: [], added: [] };
  return {
    calls,
    ports: {
      createLogin: (email: string) => {
        calls.created.push(email);
        return Promise.resolve(overrides.taken === true ? ({ taken: true } as const) : { id: "u-new" });
      },
      deleteLogin: (id: string) => {
        calls.deleted.push(id);
        return overrides.deleteFails === true ? Promise.reject(new Error("delete failed")) : Promise.resolve();
      },
      add: (id: string) => {
        calls.added.push(id);
        return Promise.resolve(overrides.addError ?? null);
      },
      readBack: () => Promise.resolve(overrides.readBack ?? true),
    },
  };
}

const input = { email: "maria@example.com", displayName: "Maria Lopez", role: "office" as const, jobId: null, pay: { type: "weekly" as const, cents: 115000 } };

async function caught(run: Promise<unknown>): Promise<unknown> {
  try {
    await run;
  } catch (error) {
    return error;
  }
  return null;
}

describe("addStaffWith", () => {
  it("creates the login, adds the person and keeps the login", async () => {
    const p = ports();
    await expect(addStaffWith(p.ports, input)).resolves.toEqual({ userId: "u-new" });
    expect(p.calls).toEqual({ created: ["maria@example.com"], deleted: [], added: ["u-new"] });
  });

  it("says the email already has a login, and adds nothing", async () => {
    const p = ports({ taken: true });
    const error = await caught(addStaffWith(p.ports, input));
    expect(error).toEqual(new PeopleError("This email already has a login. Use Invite someone instead."));
    expect(p.calls.added).toEqual([]);
  });

  it("deletes the login when the database refuses, and passes the reason on", async () => {
    const p = ports({ addError: { code: "22023", message: "There's an open invitation for this email. Revoke it first." } });
    const error = await caught(addStaffWith(p.ports, input));
    expect(error).toEqual(new PeopleError("There's an open invitation for this email. Revoke it first."));
    expect(p.calls.deleted).toEqual(["u-new"]);
  });

  it("deletes the login on any other database error", async () => {
    const p = ports({ addError: { code: "XX000", message: "boom" } });
    const error = await caught(addStaffWith(p.ports, input));
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(PeopleError);
    expect(p.calls.deleted).toEqual(["u-new"]);
  });

  it("deletes the login when the new person can't be read back", async () => {
    const p = ports({ readBack: false });
    const error = await caught(addStaffWith(p.ports, input));
    expect(error).toEqual(new PeopleError("Nothing was saved. Try again."));
    expect(p.calls.deleted).toEqual(["u-new"]);
  });

  it("keeps the first error when the login can't be deleted", async () => {
    const p = ports({ addError: { code: "22023", message: "There's an open invitation for this email. Revoke it first." }, deleteFails: true });
    const error = await caught(addStaffWith(p.ports, input));
    expect(error).toBeInstanceOf(Error);
    expect(error instanceof Error ? error.message : "").toContain("u-new");
    expect(error instanceof AggregateError ? error.errors[0] : null).toEqual(new PeopleError("There's an open invitation for this email. Revoke it first."));
  });
});
