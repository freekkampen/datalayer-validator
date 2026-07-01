import { describe, it, expect } from "vitest";
import { validate } from "../src/validate.js";

const codes = (r) => r.findings.map((f) => f.code);

describe("purchase", () => {
  it("passes a well-formed purchase", () => {
    const r = validate({
      event: "purchase",
      ecommerce: {
        transaction_id: "T-1",
        value: 10,
        currency: "EUR",
        items: [{ item_id: "A", item_name: "A", price: 10, quantity: 1 }],
      },
    });
    expect(r.summary.error).toBe(0);
    expect(codes(r)).not.toContain("value-without-currency");
  });

  it("flags value without currency (the silent revenue killer)", () => {
    const r = validate({ event: "purchase", ecommerce: { transaction_id: "T", value: 10, items: [{ item_id: "A" }] } });
    expect(codes(r)).toContain("value-without-currency");
    expect(r.summary.error).toBeGreaterThan(0);
  });

  it("flags a string value", () => {
    const r = validate({ event: "purchase", ecommerce: { transaction_id: "T", value: "10", currency: "EUR", items: [{ item_id: "A" }] } });
    expect(codes(r)).toContain("value-type");
  });

  it("flags lowercase / malformed currency", () => {
    const r = validate({ event: "purchase", ecommerce: { transaction_id: "T", value: 10, currency: "eur", items: [{ item_id: "A" }] } });
    expect(codes(r)).toContain("currency-format");
  });

  it("requires transaction_id", () => {
    const r = validate({ event: "purchase", ecommerce: { value: 10, currency: "EUR", items: [{ item_id: "A" }] } });
    expect(codes(r)).toContain("missing-transaction-id");
  });

  it("requires non-empty items", () => {
    const r = validate({ event: "purchase", ecommerce: { transaction_id: "T", value: 10, currency: "EUR", items: [] } });
    expect(codes(r)).toContain("empty-items");
  });
});

describe("items", () => {
  it("requires item_id or item_name", () => {
    const r = validate({ event: "add_to_cart", ecommerce: { currency: "EUR", value: 5, items: [{ price: 5 }] } });
    expect(codes(r)).toContain("item-id-or-name");
  });

  it("warns when value doesn't match item total", () => {
    const r = validate({
      event: "purchase",
      ecommerce: { transaction_id: "T", value: 999, currency: "EUR", items: [{ item_id: "A", price: 10, quantity: 1 }] },
    });
    expect(codes(r)).toContain("value-item-mismatch");
  });
});

describe("UA shape", () => {
  it("detects Universal Analytics enhanced ecommerce", () => {
    const r = validate({ event: "purchase", ecommerce: { purchase: { actionField: { id: "T" }, products: [{ id: "A" }] } } });
    expect(codes(r)).toContain("ua-shape");
    expect(r.summary.error).toBeGreaterThan(0);
  });

  it("detects a top-level products array", () => {
    const r = validate({ event: "purchase", ecommerce: { products: [{ id: "A" }] } });
    expect(codes(r)).toContain("ua-shape");
  });
});

describe("cross-push", () => {
  it("catches duplicate transaction_id across purchases", () => {
    const dl = [
      { event: "purchase", ecommerce: { transaction_id: "T-1", value: 10, currency: "EUR", items: [{ item_id: "A" }] } },
      { event: "purchase", ecommerce: { transaction_id: "T-1", value: 10, currency: "EUR", items: [{ item_id: "A" }] } },
    ];
    const r = validate(dl);
    expect(codes(r)).toContain("duplicate-transaction");
  });

  it("ignores gtm.js housekeeping pushes", () => {
    const r = validate([{ event: "gtm.js" }, { event: "gtm.dom" }]);
    expect(r.findings).toHaveLength(0);
  });
});

describe("pii", () => {
  it("warns on an email in the dataLayer", () => {
    const r = validate({ event: "login", user_email: "a@b.com" });
    expect(codes(r)).toContain("pii-email");
  });
});

describe("shapes", () => {
  it("accepts a bare ecommerce object (top-level params)", () => {
    const r = validate({ event: "purchase", transaction_id: "T", value: 10, currency: "EUR", items: [{ item_id: "A" }] });
    expect(r.summary.error).toBe(0);
  });

  it("warns when ecommerce data has no event key", () => {
    const r = validate({ ecommerce: { transaction_id: "T", value: 10, currency: "EUR", items: [{ item_id: "A" }] } });
    expect(codes(r)).toContain("missing-event");
  });

  it("reports nothing for an empty/irrelevant input", () => {
    expect(validate({}).findings).toHaveLength(0);
    expect(validate([]).summary.pushes).toBe(0);
  });
});
