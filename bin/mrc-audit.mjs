#!/usr/bin/env node
/**
 * mrc-audit — CLI wrapper around the public /v1/audit/scan endpoint.
 *
 * Usage:
 *   npx mrc-audit scan https://your-mcp.com
 *   npx mrc-audit scan https://your-mcp.com --json
 *
 * No install, no config, no signup. Runs stateless checks and prints a
 * colored report. For full features (drift detection, SLA, compliance
 * reports, BYO rules), sign up at https://api.meacheal.ai/audit.
 */

const API_BASE = process.env.MRC_AUDIT_API || "https://api.meacheal.ai";

const C = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  red: "\x1b[31m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  blue: "\x1b[34m",
  cyan: "\x1b[36m",
  gray: "\x1b[90m",
};

function color(text, c) {
  return process.stdout.isTTY ? `${c}${text}${C.reset}` : text;
}

function icon(status) {
  const map = { pass: "✓", warn: "⚠", fail: "✗", fixed: "↻" };
  const colorMap = { pass: C.green, warn: C.yellow, fail: C.red, fixed: C.blue };
  return color(map[status] || "?", colorMap[status] || C.reset);
}

function printUsage() {
  console.log(`${color("mrc-audit", C.bold)} — stateless audit for your MCP/API server.

${color("Usage:", C.bold)}
  mrc-audit scan <url>           Run a public audit on the target URL
  mrc-audit scan <url> --json    Output raw JSON (for piping to jq)
  mrc-audit scanners             List all 3rd-party scanners we aggregate
  mrc-audit --help               Show this message

${color("Examples:", C.bold)}
  mrc-audit scan https://api.yourcompany.com
  mrc-audit scan https://your-mcp.smithery.ai --json | jq .results

${color("Environment:", C.bold)}
  MRC_AUDIT_API   Override API base URL (default: https://api.meacheal.ai)

${color("Get full audit (history / SLA / compliance reports):", C.cyan)}
  https://api.meacheal.ai/audit
`);
}

async function cmdScan(target, opts) {
  if (!target) {
    console.error(color("Error: target URL required", C.red));
    printUsage();
    process.exit(1);
  }
  try { new URL(target); } catch {
    console.error(color(`Error: invalid URL: ${target}`, C.red));
    process.exit(1);
  }

  process.stderr.write(color(`Scanning ${target} ...\n`, C.dim));
  const t0 = Date.now();
  const resp = await fetch(`${API_BASE}/v1/audit/scan`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ target }),
  });

  if (!resp.ok) {
    console.error(color(`Scan failed: HTTP ${resp.status}`, C.red));
    try {
      const err = await resp.json();
      console.error(err);
    } catch { /* ignore */ }
    process.exit(1);
  }

  const data = await resp.json();
  const latencyMs = Date.now() - t0;

  if (opts.json) {
    console.log(JSON.stringify(data, null, 2));
    return;
  }

  // Pretty print
  console.log();
  console.log(color(`mrc-audit report for ${data.target}`, C.bold));
  console.log(color(`━`.repeat(60), C.gray));
  const s = data.summary;
  const verdict = s.fail > 0
    ? color("FAIL", C.red)
    : s.warn > 0 ? color("WARN", C.yellow) : color("PASS", C.green);
  console.log(`  ${verdict}  ${color(`${s.pass} pass`, C.green)} / ${color(`${s.warn} warn`, C.yellow)} / ${color(`${s.fail} fail`, C.red)}`);
  console.log(color(`  Completed in ${latencyMs}ms`, C.dim));
  console.log();

  // Group by category
  const byCategory = {};
  for (const r of data.results) {
    if (!byCategory[r.category]) byCategory[r.category] = [];
    byCategory[r.category].push(r);
  }

  for (const [cat, rows] of Object.entries(byCategory)) {
    console.log(color(`[${cat.toUpperCase()}]`, C.bold + C.cyan));
    for (const r of rows) {
      console.log(`  ${icon(r.status)} ${r.check.padEnd(38)} ${color(r.detail, C.dim)}`);
    }
    console.log();
  }

  console.log(color("━".repeat(60), C.gray));
  console.log(color(`For drift detection, SLA uptime %, compliance reports,`, C.dim));
  console.log(color(`and BYO rules: ${data.upgrade_for_full_audit}`, C.cyan));
  console.log();
}

async function cmdScanners() {
  const resp = await fetch(`${API_BASE}/v1/audit/scanners`);
  if (!resp.ok) { console.error(`HTTP ${resp.status}`); process.exit(1); }
  const data = await resp.json();
  console.log(color("\nRegistered 3rd-party scanners (aggregated into paid audit):\n", C.bold));
  for (const s of data.scanners) {
    console.log(`  ${color(s.enabled ? "✓" : "○", s.enabled ? C.green : C.gray)} ${color(s.name, C.bold)}`);
    console.log(`    ${color(s.id, C.dim)}`);
    console.log(`    ${s.description}\n`);
  }
}

// ═══ Entry ═══

const args = process.argv.slice(2);
if (args.length === 0 || args.includes("--help") || args.includes("-h")) {
  printUsage();
  process.exit(0);
}

const cmd = args[0];
const rest = args.slice(1);
const opts = { json: rest.includes("--json") };
const positional = rest.filter(a => !a.startsWith("--"));

(async () => {
  try {
    if (cmd === "scan") {
      await cmdScan(positional[0], opts);
    } else if (cmd === "scanners") {
      await cmdScanners();
    } else {
      console.error(color(`Unknown command: ${cmd}`, C.red));
      printUsage();
      process.exit(1);
    }
  } catch (e) {
    console.error(color(`Error: ${e.message}`, C.red));
    process.exit(1);
  }
})();
