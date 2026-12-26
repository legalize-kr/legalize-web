import assert from "node:assert/strict";
import test from "node:test";
import { batchStart, checkUpdates } from "./wait-for-dataset-updates.mjs";

const start = Date.parse("2026-12-24T10:00:00Z");
const runs = ["laws", "precedent", "admrule", "ordinance"].map((name, i) => ({
  path: `.github/workflows/daily-${name}-update.yml`,
  head_branch: "main",
  event: "schedule",
  created_at: `2026-12-24T${10 + i}:00:00Z`,
  status: "completed",
  conclusion: "success",
}));

test("one batch spans both KST and UTC midnight", () => {
  for (const hour of [0, 7, 12, 23]) {
    assert.equal(batchStart(start + hour * 3600000), start);
  }
  assert.equal(batchStart(start + 86400000), start + 86400000);
});

test("four successful publications suffice regardless of cache refresh", () => {
  const cache = { ...runs[0], path: ".github/workflows/daily-cache-refresh.yml", conclusion: "failure" };
  assert.equal(checkUpdates([...runs, cache], start).ready, true);
});

test("missing, queued and running publications block checkout", () => {
  const [laws, precedent, admrule, ordinance] = runs;
  for (const status of ["queued", "in_progress", "waiting"]) {
    const pending = { ...ordinance, status, conclusion: null };
    assert.equal(checkUpdates([laws, precedent, admrule, pending], start).ready, false);
  }
  assert.equal(checkUpdates([laws, precedent, admrule], start).ready, false);
});

test("old, manual and unrelated runs cannot fill a missing scheduled update", () => {
  const other = [
    { ...runs[0], created_at: "2026-12-23T18:30:00Z" },
    { ...runs[0], head_branch: "other" },
    { ...runs[0], event: "workflow_dispatch" },
  ];
  assert.equal(checkUpdates([...runs.slice(1), ...other], start).ready, false);
});

test("newer unsuccessful run overrides an earlier success regardless of API order", () => {
  for (const conclusion of ["failure", "cancelled", "timed_out", "skipped"]) {
    const failed = { ...runs[2], created_at: "2026-12-24T18:00:00Z", conclusion };
    for (const list of [[...runs, failed], [failed, ...runs]]) {
      const result = checkUpdates(list, start);
      assert.equal(result.ready, false);
      assert.equal(result.failed, true);
    }
  }
});
