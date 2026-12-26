import { setTimeout as sleep } from "node:timers/promises";

const datasets = ["laws", "precedent", "admrule", "ordinance"];
const hour = 3600000;

// The first publication is scheduled at 19:00 KST (10:00 UTC).
export function batchStart(now) {
  const date = new Date(now);
  const start = date.setUTCHours(10, 0, 0, 0);
  return start <= now ? start : start - 24 * hour;
}

export function checkUpdates(runs, start) {
  const latest = datasets.map((name) => {
    const path = `.github/workflows/daily-${name}-update.yml`;
    return runs
      .filter((run) =>
        run.path === path && run.event === "schedule" && run.head_branch === "main" &&
        Date.parse(run.created_at) >= start && Date.parse(run.created_at) < start + 24 * hour
      )
      .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  });
  const failed = latest.some((run) => run?.status === "completed" && run.conclusion !== "success");
  return {
    failed,
    ready: !failed && latest.every((run) => run?.status === "completed"),
    details: latest.map((run, i) =>
      `${datasets[i]}: ${run?.conclusion ?? run?.status ?? "missing"} ${run?.html_url ?? ""}`
    ).join("\n"),
  };
}

async function waitForUpdates() {
  const start = batchStart(Date.now());
  const url = new URL("https://api.github.com/repos/legalize-kr/legalize-pipeline/actions/runs");
  url.search = new URLSearchParams({
    branch: "main",
    event: "schedule",
    created: `>=${new Date(start).toISOString().slice(0, 19)}Z`,
    per_page: "100",
  });
  console.log(`Checking publications since ${new Date(start).toISOString()}`);

  // Public endpoint. The workflow step bounds the wait even if a schedule is dropped.
  while (batchStart(Date.now()) === start) {
    const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(`Cannot read pipeline runs: HTTP ${response.status}`);
    const { workflow_runs: runs } = await response.json();
    const result = checkUpdates(runs, start);
    console.log(result.details);
    if (result.failed) throw new Error("Daily dataset publication failed");
    if (result.ready) return;
    await sleep(5 * 60000);
  }
  throw new Error("A new publication cycle started before all datasets were ready");
}

if (import.meta.main) await waitForUpdates();
