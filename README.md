# dlcheck — GA4 dataLayer validator

Validate a Google Analytics 4 `dataLayer` payload against the GA4 ecommerce schema, and catch the mistakes that quietly break purchase tracking: a `value` with no `currency`, a string where GA4 wants a number, a Universal Analytics payload GA4 can't read, an item with no `item_id` or `item_name`, the same `transaction_id` firing twice.

Zero runtime dependencies. Runs anywhere Node 18+ runs. Made by [Freek Kampen](https://freekkampen.com).

## Install

```bash
npm install -g datalayer-validator
# or run it once without installing:
npx datalayer-validator examples/purchase-good.json
```

The command is `dlcheck`.

## Use

```bash
dlcheck event.json                 # validate a file
dlcheck a.json b.json              # validate several
cat push.json | dlcheck            # read from stdin
dlcheck --json event.json          # machine-readable output
dlcheck --strict event.json        # treat warnings as failures (CI)
```

It accepts a single event object, a full `dataLayer` array, or a bare `ecommerce` object, so you can paste `JSON.stringify(dataLayer)` straight from the console.

### Example

```bash
$ dlcheck examples/purchase-bad.json
dataLayer validation
  ✗ `transaction_id` is required for `purchase`. (ecommerce.transaction_id)
  ✗ `value` must be a number, got "59,98" (string). A string value is dropped by GA4. (ecommerce.value)
  ✗ `value` is set but `currency` is missing. GA4 discards revenue when currency is absent. (ecommerce.currency)
  ✗ Each item needs `item_id` or `item_name` (at least one). (ecommerce.items.1)
  ▲ Value at `#0.customer_email` looks like an email address. Don't put raw PII in the dataLayer. (#0.customer_email)

1 push(es) · 4 errors · 1 warning
```

Exit code is `0` when clean, `1` when there are errors (or warnings under `--strict`), `2` on bad input. Drop it in CI to fail a build when a `dataLayer` regression sneaks in.

## What it checks

**Per event**
- Required parameters for each GA4 recommended ecommerce event (`purchase`, `add_to_cart`, `view_item`, `begin_checkout`, `refund`, and the rest).
- `value` is a number, not a string.
- `currency` is a valid ISO 4217 code, and is present whenever `value` is (missing currency = GA4 silently drops the revenue).
- `items` exists, is non-empty, and every item has an `item_id` or `item_name`.
- `value` roughly reconciles with the item line totals (a warning, since shipping/tax/discounts legitimately differ).
- Universal Analytics Enhanced Ecommerce shapes (`ecommerce.purchase.actionField`, `products`) that GA4 can't read.
- Raw PII (emails, phone numbers) that shouldn't sit in a `dataLayer`.

**Across the whole dataLayer**
- The same `transaction_id` on more than one `purchase` event: the number-one cause of inflated GA4 revenue (a double-firing receipt page).

GTM housekeeping pushes (`gtm.js`, `gtm.dom`, …) are ignored.

## Use it as a library

```js
import { validate } from "datalayer-validator";

const { findings, summary } = validate(window.dataLayer);
// findings: [{ level: "error"|"warn"|"info", code, message, path }]
// summary:  { error, warn, info, pushes }
```

## Scope

This validates *structure and types* against the GA4 spec. It does not open a browser or watch live hits, so it won't tell you whether a tag actually fired or reached GA4. Pair it with GTM Preview or a network inspector for that. It's the fast, scriptable first line of defence: get the payload shape right before you debug the pipe.

## License

MIT © Freek Kampen
