import { afterEach, describe, expect, it, vi } from "vitest";
import { createResendTransport, isReservedAddress, NOT_SENT_RESERVED } from "~/lib/outbound/resend.server";

afterEach(() => {
  vi.unstubAllGlobals();
});

function world() {
  const fetched = vi.fn(() => Promise.resolve(Response.json({ id: "em_1" })));
  vi.stubGlobal("fetch", fetched);
  const transport = createResendTransport("re_test", "John Osborn <john@osborn-mail.net>");
  return { fetched, send: (to: string) => transport.send({ to, subject: "s", html: "<p>h</p>", text: "t", idempotencyKey: "k" }) };
}

describe("what reaches Resend", () => {
  it("never an address nobody can have", async () => {
    const { fetched, send } = world();
    for (const to of ["t-1f2e@example.test", "owner@review.example.test", "a@b.invalid", "A@Example.COM"]) {
      expect(await send(to), to).toEqual({ providerId: NOT_SENT_RESERVED });
    }
    expect(fetched).not.toHaveBeenCalled();
  });

  it("every real address, close lookalikes included", async () => {
    const { fetched, send } = world();
    const real = ["dana@gmail.com", "chris@latest.com", "office@test.com", "a@myexample.com", "test@contest", "example.test@gmail.com"];
    for (const to of real) {
      expect(isReservedAddress(to), to).toBe(false);
      expect(await send(to)).toEqual({ providerId: "em_1" });
    }
    expect(fetched).toHaveBeenCalledTimes(real.length);
  });
});
