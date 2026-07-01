// Core engine. Takes whatever you throw at it (one push, a dataLayer array, an
// ecommerce object) and returns a flat list of findings. No I/O, no colours —
// that lives in the CLI. Import { validate } directly to use it in code/CI.

import {
  GA4_ECOMMERCE_EVENTS,
  MONETARY_EVENTS,
  isEcommerceEvent,
  GTM_INTERNAL_EVENTS,
  UA_ACTION_KEYS,
  ISO_4217,
  EMAIL_RE,
  PHONE_RE,
} from "./rules.js";

const LEVELS = { error: 3, warn: 2, info: 1 };

function finding(level, code, message, path) {
  return { level, code, message, path };
}

function isPlainObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function isNumber(v) {
  return typeof v === "number" && Number.isFinite(v);
}

// Turn arbitrary input into an ordered list of dataLayer pushes.
export function normalizePushes(input) {
  if (Array.isArray(input)) return input.filter(isPlainObject);
  if (isPlainObject(input)) return [input];
  return [];
}

// Where do the ecommerce params live for this push? GA4/GTM standard is a nested
// `ecommerce` object; some setups put them at the top level of the push.
function resolveEcommerce(push) {
  if (isPlainObject(push.ecommerce)) return { ecommerce: push.ecommerce, path: "ecommerce" };
  if ("items" in push || "transaction_id" in push || "value" in push) {
    return { ecommerce: push, path: "" };
  }
  return { ecommerce: null, path: "" };
}

function join(base, key) {
  return base ? `${base}.${key}` : `${key}`;
}

// Detect a Universal Analytics Enhanced Ecommerce payload (GA4 ignores it).
function checkUaShape(ecom, path, out) {
  if (Array.isArray(ecom.products)) {
    out.push(finding("error", "ua-shape", "`products` is Universal Analytics Enhanced Ecommerce. GA4 reads `items`, not `products` — nothing here will be tracked.", join(path, "products")));
    return true;
  }
  for (const key of UA_ACTION_KEYS) {
    if (isPlainObject(ecom[key]) && (Array.isArray(ecom[key].products) || isPlainObject(ecom[key].actionField))) {
      out.push(finding("error", "ua-shape", `\`${key}.${ecom[key].actionField ? "actionField" : "products"}\` is Universal Analytics shape. GA4 expects a flat \`items\` array with \`transaction_id\`/\`value\` alongside it.`, join(path, key)));
      return true;
    }
  }
  return false;
}

function checkCurrency(ecom, name, spec, path, out) {
  const hasValue = "value" in ecom && ecom.value !== null && ecom.value !== "";
  const hasCurrency = "currency" in ecom && ecom.currency !== null && ecom.currency !== "";

  if (hasValue && !isNumber(ecom.value)) {
    out.push(finding("error", "value-type", `\`value\` must be a number, got ${JSON.stringify(ecom.value)} (${typeof ecom.value}). A string value is dropped by GA4.`, join(path, "value")));
  }
  if (hasValue && hasCurrency && typeof ecom.currency === "string" && !ISO_4217.test(ecom.currency)) {
    out.push(finding("error", "currency-format", `\`currency\` must be a 3-letter uppercase ISO 4217 code (e.g. "EUR"), got ${JSON.stringify(ecom.currency)}.`, join(path, "currency")));
  }
  // The classic silent revenue-killer: value with no currency → GA4 drops the revenue.
  if (hasValue && !hasCurrency) {
    out.push(finding("error", "value-without-currency", "`value` is set but `currency` is missing. GA4 discards revenue when currency is absent.", join(path, "currency")));
  }
  if (!hasValue && hasCurrency && MONETARY_EVENTS.has(name)) {
    out.push(finding("warn", "currency-without-value", "`currency` is set but `value` is missing.", join(path, "value")));
  }
  if (spec.value === "required" && !hasValue) {
    out.push(finding("error", "missing-value", `\`value\` is required for \`${name}\`.`, join(path, "value")));
  }
  if (spec.value === "recommended" && !hasValue) {
    out.push(finding("info", "no-value", `\`value\` is recommended for \`${name}\` (needed for revenue metrics).`, join(path, "value")));
  }
}

function checkItems(ecom, name, spec, path, out) {
  const need = spec.items;
  const has = Array.isArray(ecom.items);

  if (!has) {
    if (need === "required") {
      out.push(finding("error", "missing-items", `\`items\` array is required for \`${name}\`.`, join(path, "items")));
    } else if (need === "recommended") {
      out.push(finding("info", "no-items", `\`items\` is recommended for \`${name}\`.`, join(path, "items")));
    }
    return;
  }
  if (ecom.items.length === 0) {
    out.push(finding("error", "empty-items", `\`items\` is an empty array for \`${name}\`.`, join(path, "items")));
    return;
  }

  ecom.items.forEach((item, i) => {
    const ip = join(join(path, "items"), i);
    if (!isPlainObject(item)) {
      out.push(finding("error", "item-type", "Item must be an object.", ip));
      return;
    }
    const hasId = "item_id" in item && item.item_id !== "" && item.item_id != null;
    const hasName = "item_name" in item && item.item_name !== "" && item.item_name != null;
    if (!hasId && !hasName) {
      out.push(finding("error", "item-id-or-name", "Each item needs `item_id` or `item_name` (at least one).", ip));
    }
    if ("price" in item && item.price != null && !isNumber(item.price)) {
      out.push(finding("warn", "item-price-type", `\`price\` should be a number, got ${JSON.stringify(item.price)}.`, join(ip, "price")));
    }
    if ("quantity" in item && item.quantity != null && (!isNumber(item.quantity) || !Number.isInteger(item.quantity))) {
      out.push(finding("warn", "item-quantity-type", `\`quantity\` should be an integer, got ${JSON.stringify(item.quantity)}.`, join(ip, "quantity")));
    }
  });

  // Soft reconciliation: does value roughly equal sum(price*qty)? Differences are
  // legitimate (shipping, tax, discounts) so this is only a warning.
  if (isNumber(ecom.value) && ecom.value > 0) {
    let sum = 0;
    let computable = true;
    for (const item of ecom.items) {
      if (!isPlainObject(item) || !isNumber(item.price)) { computable = false; break; }
      const qty = isNumber(item.quantity) ? item.quantity : 1;
      sum += item.price * qty;
    }
    if (computable && Math.abs(sum - ecom.value) > 0.01) {
      out.push(finding("warn", "value-item-mismatch", `\`value\` (${ecom.value}) doesn't match the item total (${round2(sum)}). Fine if it includes shipping/tax/discounts — worth confirming.`, join(path, "value")));
    }
  }
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function checkRequiredScalars(ecom, name, spec, path, out) {
  for (const key of ["transaction_id"]) {
    if (spec[key] === "required") {
      const v = ecom[key];
      if (v == null || v === "") {
        out.push(finding("error", `missing-${key.replace(/_/g, "-")}`, `\`${key}\` is required for \`${name}\`.`, join(path, key)));
      }
    }
  }
}

function checkPii(push, index, out) {
  const scan = (obj, base) => {
    for (const [k, v] of Object.entries(obj)) {
      const p = join(base, k);
      if (typeof v === "string") {
        if (EMAIL_RE.test(v)) out.push(finding("warn", "pii-email", `Value at \`${p}\` looks like an email address. Don't put raw PII in the dataLayer — hash it or drop it.`, p));
        else if (PHONE_RE.test(v.trim()) && v.replace(/\D/g, "").length >= 8) out.push(finding("warn", "pii-phone", `Value at \`${p}\` looks like a phone number. Don't put raw PII in the dataLayer.`, p));
      } else if (isPlainObject(v)) {
        scan(v, p);
      } else if (Array.isArray(v)) {
        v.forEach((el, i) => isPlainObject(el) && scan(el, join(p, i)));
      }
    }
  };
  scan(push, `#${index}`);
}

// Validate one push. `index` is its position for messages.
function validatePush(push, index, out) {
  const name = typeof push.event === "string" ? push.event : undefined;

  if (name && GTM_INTERNAL_EVENTS.has(name)) return; // housekeeping push

  const { ecommerce, path } = resolveEcommerce(push);

  // A GTM push that fires a tag needs an `event` key. Only nag when there's
  // ecommerce data but no event to trigger on.
  if (!name && ecommerce) {
    out.push(finding("warn", "missing-event", "Ecommerce data present but no `event` key — no GTM trigger can fire on this push.", `#${index}`));
  }

  checkPii(push, index, out);

  if (!ecommerce) {
    if (name && !isEcommerceEvent(name)) return; // a non-ecommerce custom event; nothing to check here
    return;
  }

  if (checkUaShape(ecommerce, path, out)) return; // UA payload — further GA4 checks are moot

  const resolvedName = isEcommerceEvent(name) ? name : guessEventFromShape(ecommerce);
  if (!resolvedName) {
    out.push(finding("info", "unknown-event", `\`${name ?? "(no event)"}\` isn't a GA4 recommended ecommerce event; validating item structure only.`, `#${index}`));
    // still sanity-check items if present
    if (Array.isArray(ecommerce.items)) checkItems(ecommerce, name ?? "event", { items: "recommended" }, path, out);
    return;
  }

  const spec = GA4_ECOMMERCE_EVENTS[resolvedName];
  checkRequiredScalars(ecommerce, resolvedName, spec, path, out);
  checkItems(ecommerce, resolvedName, spec, path, out);
  checkCurrency(ecommerce, resolvedName, spec, path, out);
}

// Best-effort event name from payload shape when `event` isn't a GA4 name.
function guessEventFromShape(ecom) {
  if ("transaction_id" in ecom && "value" in ecom) return "purchase";
  return null;
}

// Cross-push checks: the same transaction_id appearing on more than one purchase
// is the #1 cause of inflated revenue (double-fire on receipt-page reload).
function checkDuplicateTransactions(pushes, out) {
  const seen = new Map();
  pushes.forEach((push, i) => {
    if (!isPlainObject(push)) return;
    const { ecommerce } = resolveEcommerce(push);
    const name = push.event;
    if (!ecommerce || name !== "purchase") return;
    const tid = ecommerce.transaction_id;
    if (tid == null || tid === "") return;
    if (seen.has(tid)) {
      out.push(finding("error", "duplicate-transaction", `transaction_id "${tid}" appears on ${seen.get(tid) + 1}+ purchase events. Deduplicate — this double-counts revenue in GA4.`, `#${i}.ecommerce.transaction_id`));
    }
    seen.set(tid, (seen.get(tid) ?? 0) + 1);
  });
}

/**
 * Validate a dataLayer / event / ecommerce object.
 * @returns {{ findings: Array, summary: {error:number,warn:number,info:number,pushes:number} }}
 */
export function validate(input) {
  const pushes = normalizePushes(input);
  const findings = [];
  pushes.forEach((push, i) => validatePush(push, i, findings));
  checkDuplicateTransactions(pushes, findings);

  const summary = { error: 0, warn: 0, info: 0, pushes: pushes.length };
  for (const f of findings) summary[f.level]++;
  // stable order: errors first, then warns, then info, preserving discovery order
  findings.sort((a, b) => LEVELS[b.level] - LEVELS[a.level]);
  return { findings, summary };
}
