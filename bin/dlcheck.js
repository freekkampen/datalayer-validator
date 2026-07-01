#!/usr/bin/env node
// dlcheck — validate a GA4 dataLayer / ecommerce payload.
//
//   dlcheck event.json            validate a file
//   dlcheck a.json b.json         validate several
//   cat push.json | dlcheck       read from stdin
//   dlcheck -                     read from stdin (explicit)
//   dlcheck --json event.json     machine-readable output
//   dlcheck --strict event.json   treat warnings as failures
//
// Exit codes: 0 = clean (or only notes), 1 = errors (or warnings with --strict),
// 2 = bad usage / unreadable input. CI-friendly.

import { readFile } from "node:fs/promises";
import { validate } from "../src/validate.js";
import { formatReport } from "../src/format.js";

const HELP = `dlcheck — GA4 dataLayer validator

Usage:
  dlcheck [options] [file ...]
  cat payload.json | dlcheck

Options:
  --json         Output findings as JSON.
  --strict       Exit non-zero on warnings too (not just errors).
  --quiet        Only print files that have findings.
  -h, --help     Show this help.
  -v, --version  Show version.

Accepts a single event object, a full dataLayer array, or a bare ecommerce
object. Reads stdin when no file is given.`;

function parseArgs(argv) {
  const opts = { json: false, strict: false, quiet: false, files: [] };
  for (const a of argv) {
    if (a === "--json") opts.json = true;
    else if (a === "--strict") opts.strict = true;
    else if (a === "--quiet") opts.quiet = true;
    else if (a === "-h" || a === "--help") opts.help = true;
    else if (a === "-v" || a === "--version") opts.version = true;
    else if (a === "-") opts.files.push("-");
    else if (a.startsWith("-")) opts.unknown = a;
    else opts.files.push(a);
  }
  return opts;
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

async function getVersion() {
  try {
    const url = new URL("../package.json", import.meta.url);
    const pkg = JSON.parse(await readFile(url, "utf8"));
    return pkg.version;
  } catch {
    return "unknown";
  }
}

async function run() {
  const opts = parseArgs(process.argv.slice(2));

  if (opts.help) { process.stdout.write(HELP + "\n"); return 0; }
  if (opts.version) { process.stdout.write((await getVersion()) + "\n"); return 0; }
  if (opts.unknown) { process.stderr.write(`Unknown option: ${opts.unknown}\n\n${HELP}\n`); return 2; }

  // Collect (source, rawText) pairs.
  const inputs = [];
  if (opts.files.length === 0 || (opts.files.length === 1 && opts.files[0] === "-")) {
    if (process.stdin.isTTY) { process.stderr.write("No input. Pass a file or pipe JSON to stdin.\n\n" + HELP + "\n"); return 2; }
    inputs.push({ source: "stdin", text: await readStdin() });
  } else {
    for (const f of opts.files) {
      if (f === "-") { inputs.push({ source: "stdin", text: await readStdin() }); continue; }
      try {
        inputs.push({ source: f, text: await readFile(f, "utf8") });
      } catch {
        process.stderr.write(`Cannot read file: ${f}\n`);
        return 2;
      }
    }
  }

  const results = [];
  let exit = 0;

  for (const { source, text } of inputs) {
    let data;
    try {
      data = JSON.parse(text);
    } catch (e) {
      process.stderr.write(`Invalid JSON in ${source}: ${e.message}\n`);
      exit = 2;
      continue;
    }
    const result = validate(data);
    results.push({ source, ...result });

    const failed = result.summary.error > 0 || (opts.strict && result.summary.warn > 0);
    if (failed) exit = exit === 2 ? 2 : 1;
  }

  if (opts.json) {
    process.stdout.write(JSON.stringify(results.length === 1 ? results[0] : results, null, 2) + "\n");
    return exit;
  }

  const blocks = [];
  for (const r of results) {
    if (opts.quiet && r.findings.length === 0) continue;
    blocks.push(formatReport(r, { source: results.length > 1 ? r.source : undefined }));
  }
  if (blocks.length) process.stdout.write(blocks.join("\n\n") + "\n");
  return exit;
}

run().then((code) => process.exit(code)).catch((e) => {
  process.stderr.write(`dlcheck: ${e.stack || e.message}\n`);
  process.exit(2);
});
