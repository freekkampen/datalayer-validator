// Human-readable report. ANSI colours, no dependency. Disable with NO_COLOR or
// when output isn't a TTY.

const useColor = process.env.NO_COLOR == null && process.stdout.isTTY;

const c = (code) => (s) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : s);
const red = c("31");
const yellow = c("33");
const blue = c("34");
const green = c("32");
const dim = c("2");
const bold = c("1");

const MARK = {
  error: red("✗"),
  warn: yellow("▲"),
  info: blue("i"),
};

export function formatReport({ findings, summary }, { source } = {}) {
  const lines = [];
  const where = source ? dim(` ${source}`) : "";
  lines.push(bold("dataLayer validation") + where);

  if (summary.pushes === 0) {
    lines.push(yellow("No dataLayer pushes found in the input."));
    return lines.join("\n");
  }

  if (findings.length === 0) {
    lines.push(green(`✓ ${summary.pushes} push(es) checked, no issues found.`));
    return lines.join("\n");
  }

  for (const f of findings) {
    const loc = f.path ? dim(` (${f.path})`) : "";
    lines.push(`  ${MARK[f.level]} ${f.message}${loc}`);
  }

  lines.push("");
  const parts = [];
  if (summary.error) parts.push(red(`${summary.error} error${summary.error > 1 ? "s" : ""}`));
  if (summary.warn) parts.push(yellow(`${summary.warn} warning${summary.warn > 1 ? "s" : ""}`));
  if (summary.info) parts.push(blue(`${summary.info} note${summary.info > 1 ? "s" : ""}`));
  lines.push(dim(`${summary.pushes} push(es) · `) + (parts.join(dim(" · ")) || green("clean")));

  return lines.join("\n");
}
