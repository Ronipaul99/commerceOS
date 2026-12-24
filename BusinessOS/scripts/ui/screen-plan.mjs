import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import process from "node:process";

const path = "docs/design/SCREEN_PLAN.md";
const read = name => readFileSync(name, "utf8").replaceAll("\r\n", "\n");
const app = "apps/business-web/app/(owner-auth)/";
const screens = JSON.parse(read(app + "ui-review/screens.json"));
const nav = read(app + "workspaces/navigation/map.ts");
const existing = read(path);
const marker = "## Planned screens";
const intro = existing.slice(0, existing.indexOf(marker));
const labels = [...nav.matchAll(/group\("([^"]+)",\s*\[[^\]]*\],\s*\[([^\]]*)\]/g)];
assert.equal(labels.length, 7);
for (const [, group, children] of labels) {
  for (const name of JSON.parse("[" + children + "]")) {
    assert.ok(screens.some(s => s.group === group && s.title === name), "Missing planned destination " + name);
  }
}
const titles = new Set(screens.map(s => s.title));
assert.equal(titles.size, screens.length);
for (const s of screens) {
  assert.ok(titles.has(s.next), s.next);
  assert.ok(labels.some(([, name]) => name === s.group), s.group);
  assert.ok(s.rows.length && s.rows.every(row => row.length === s.columns.length), s.title);
}
const coverage = [
  ["M00", "Capability hypotheses, domain ownership, state models, threat review, policy gates and QA design apply to every UI. No merchant menu."],
  ["M01", "Platform shells, APIs, isolation, jobs, security and telemetry back all screens. Separate POS and Admin shells remain restricted."],
  ["M08", "Release assurance, recovery, security, operations and external validation are verification work. No merchant console."],
  ["M09.08", "Platform Admin only. Restricted tenant search, plan and usage history, support access review and audit. Require operator authentication. Deny confidential employee data."],
  ["M09.09", "Paid launch requires legal, security and finance approval outside merchant screens."],
  ["M12.05", "Native mobile uses task-oriented Home, Orders, Scan, Tasks and More. Preserve branch selection, role-specific lookup, offline drafts and reauthentication. Web previews do not implement native mobile."],
  ["M12.07", "Capacity and tenant fairness are internal operational requirements."],
  ["M12.08", "Release governance and backlog evolution remain process work."],
  ["MF", "Deferred storefront contracts, builder and customer checkout remain outside the product UI until approved."],
];
const ids = text => [...text.matchAll(/^(M(?:\d\d|F)\.\d\d),/gm)].map(m => m[1]);
const trace = ids(read("docs/product/FEATURE_TRACEABILITY.csv"));
const tracker = ids(read("prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/WORK_ITEM_STATUS.csv"));
assert.deepEqual(trace.toSorted(), tracker.toSorted());
assert.equal(new Set(trace).size, 123);
const covered = new Set([...intro.matchAll(/\bM\d\d\.\d\d\b/g)].map(m => m[0]).concat(screens.flatMap(s => s.ids)));
const list = coverage.map(([prefix, reason]) => {
  const selected = trace.filter(id => id.startsWith(prefix));
  selected.forEach(id => covered.add(id));
  return "- " + selected.join(", ") + " / " + reason;
});
assert.deepEqual([...covered].toSorted(), trace.toSorted());
const sections = labels.map(([, group]) => [
  "### " + group, "",
  "| Screen | Pattern and actor | Source | Purpose and fields | Primary action and handoff | Exception |",
  "|---|---|---|---|---|---|",
  ...screens.filter(s => s.group === group).map(s =>
    "| " + [s.title, s.kind + " / " + s.actor, s.ids.join(", "), s.goal + ". " + s.columns.join(", "), s.action + " / " + s.next, s.exception].join(" | ") + " |"),
].join("\n"));
const output = intro + marker + "\n\n" + screens.length + " design previews including contextual forms and details. " +
  "The [fixture definitions](../../apps/business-web/app/%28owner-auth%29/ui-review/screens.json) supply the screen contracts and examples. " +
  "Update this section with `node scripts/ui/screen-plan.mjs --write`.\n\n" +
  sections.join("\n\n") + "\n\n## Separate surfaces and non-screen work\n\n" + list.join("\n") + "\n";
if (process.argv.includes("--write")) writeFileSync(path, output);
else assert.ok(output === existing, "Screen plan needs regeneration");
process.stdout.write("Checked " + trace.length + " work items, seven groups and " + screens.length + " designs.\n");
