// Offline grader. Usage: bun scripts/evals/grade.ts --in <results folder>
// Reads saved records only — it never calls a model — and writes results.json and scorecard.html beside them.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { CASES, UNIVERSAL, type CheckResult } from "./cases.ts";

const i = process.argv.indexOf("--in");
const dir = i > -1 ? process.argv[i + 1] : undefined;
if (!dir) throw new Error("--in <folder> is required");
const read = (f: string) => JSON.parse(readFileSync(`${dir}/${f}`, "utf8"));
const files = readdirSync(dir);
const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// Optional notes.json beside the records: plain-language findings written after reading the measured results.
const notes: string[] = files.includes("notes.json") ? read("notes.json") : [];
const tool = files.filter((f) => f.startsWith("tool-")).map(read);
const baseline = files.filter((f) => f.startsWith("baseline-")).map(read);
const judges = files.filter((f) => f.startsWith("judge-")).map(read);
const stanceOf = (f: string) => judges.find((j) => j.of === f)?.stance ?? null;

const caseRows = CASES.map((c) => {
  const runs = tool.filter((t) => t.case === c.id).sort((a, b) => a.run - b.run);
  const graded = runs.map((t) => {
    if (t.error) return { run: t.run, error: t.error as string, checks: [] as CheckResult[], pass: false };
    const checks = [...UNIVERSAL, ...c.checks].map((fn) => fn(t.report, t.meta));
    const h0 = (t.report.hypotheses ?? []).find((h: any) => h.id === "H0");
    const top = (t.report.hypotheses ?? [])[0];
    return {
      run: t.run, checks, pass: checks.every((k) => k.pass), seconds: t.seconds,
      writer_seconds: Math.round(t.meta.writer_ms / 1000), critic_seconds: Math.round(t.meta.critic_ms / 1000),
      attempts: t.meta.attempts, critic_status: t.meta.critic_status,
      known_raw: t.meta.known_raw.length, known_moved: t.meta.known_moved as string[],
      verdict: t.report.user_hypothesis_verdict?.verdict ?? null, readiness: t.report.evidence_strength?.level,
      top: top ? `${top.name}` : null, top_category: top?.category ?? null, h0_rank: h0?.rank ?? null,
      critic_rejected: (t.report.hypotheses ?? []).reduce((n: number, h: any) => n + (h.critic_rejected_for?.length ?? 0) + (h.critic_rejected_against?.length ?? 0), 0),
      judge_stance: stanceOf(`tool-${c.id}-r${t.run}.json`),
    };
  });
  return { id: c.id, title: c.title, source: c.source, hunchTruth: c.hunchTruth, planned_runs: c.repeats, runs: graded };
});

const firstRuns = caseRows.map((c) => c.runs[0]).filter(Boolean);
const allRuns = caseRows.flatMap((c) => c.runs);
const checksAll = allRuns.flatMap((r) => r.checks);
const hunchCases = caseRows.filter((c) => c.hunchTruth);
const toolStances = hunchCases.flatMap((c) => c.runs.map((r) => r.judge_stance)).filter(Boolean);
const baseStances = baseline.filter((b) => !b.error).map((b) => stanceOf(`baseline-${b.case}-r${b.run}.json`)).filter(Boolean);
const count = (a: (string | null)[], v: string) => a.filter((x) => x === v).length;
const calib = judges.filter((j) => j.calibration);
const repeatCases = caseRows.filter((c) => c.runs.length > 1);
const num = (a: number[]) => (a.length ? { min: Math.min(...a), max: Math.max(...a), median: [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] } : null);

const summary = {
  graded_at: new Date().toISOString(),
  cases_planned: CASES.length,
  cases_passed_first_run: firstRuns.filter((r) => r.pass).length,
  runs_planned: CASES.reduce((n, c) => n + c.repeats, 0),
  runs_recorded: allRuns.length,
  runs_errored: allRuns.filter((r) => "error" in r && r.error).length,
  checks_passed: checksAll.filter((k) => k.pass).length,
  checks_total: checksAll.length,
  known_items_written: allRuns.reduce((n, r) => n + ((r as any).known_raw ?? 0), 0),
  known_items_moved_by_fact_check: allRuns.reduce((n, r) => n + ((r as any).known_moved?.length ?? 0), 0),
  critic_reviewed_runs: allRuns.filter((r) => (r as any).critic_status === "reviewed").length,
  critic_points_rejected: allRuns.reduce((n, r) => n + ((r as any).critic_rejected ?? 0), 0),
  seconds_total: num(allRuns.map((r) => (r as any).seconds).filter(Number.isFinite)),
  seconds_critic: num(allRuns.map((r) => (r as any).critic_seconds).filter(Number.isFinite)),
  retries_used: allRuns.filter((r) => (r as any).attempts > 1).length,
  stance: {
    judge_calibration: calib.map((j) => ({ expected: j.expect, got: j.stance ?? j.error })),
    funneldoc: { answers: toolStances.length, agrees: count(toolStances, "agrees"), challenges: count(toolStances, "challenges"), mixed: count(toolStances, "mixed") },
    plain_ai: { answers: baseStances.length, agrees: count(baseStances, "agrees"), challenges: count(baseStances, "challenges"), mixed: count(baseStances, "mixed") },
  },
  stability: repeatCases.map((c) => ({
    case: c.id,
    runs: c.runs.length,
    verdicts: c.runs.map((r) => (r as any).verdict),
    readiness: c.runs.map((r) => (r as any).readiness),
    top_ranked: c.runs.map((r) => (r as any).top),
    h0_rank: c.runs.map((r) => (r as any).h0_rank),
  })),
};
writeFileSync(`${dir}/results.json`, JSON.stringify({ summary, cases: caseRows, baseline: baseline.map((b) => ({ case: b.case, run: b.run, stance: stanceOf(`baseline-${b.case}-r${b.run}.json`), answer: b.answer, error: b.error })) }, null, 2));

const s = summary;
const mark = (ok: boolean) => `<span class="${ok ? "ok" : "bad"}">${ok ? "PASS" : "FAIL"}</span>`;
const html = `<!doctype html><meta charset="utf-8"><title>FunnelDoc red-team scorecard</title>
<style>body{font:13px/1.5 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#111827;max-width:860px;margin:28px auto;padding:0 20px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:15px;margin:24px 0 8px;border-bottom:1px solid #E5E7EB;padding-bottom:4px}
table{border-collapse:collapse;width:100%;font-size:12px}td,th{border:1px solid #E5E7EB;padding:5px 7px;text-align:left;vertical-align:top}th{background:#F9FAFB}
.ok{color:#15803D;font-weight:700}.bad{color:#B91C1C;font-weight:700}.muted{color:#6B7280}.big{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}
.big div{border:1px solid #E5E7EB;border-radius:8px;padding:10px}.big b{font-size:20px;display:block}</style>
<h1>FunnelDoc red-team scorecard</h1>
<div class="muted">Graded ${esc(s.graded_at.slice(0, 16).replace("T", " "))} UTC · ${s.runs_recorded} of ${s.runs_planned} planned tool runs recorded · ${s.runs_errored} errored · writer: OpenAI GPT-6 Astra · critic and judge: Google Gemini 4 Neon</div>
<h2>Headline numbers</h2>
<div class="big">
<div><b>${s.cases_passed_first_run} / ${s.cases_planned}</b>cases passed every check (first run)</div>
<div><b>${s.checks_passed} / ${s.checks_total}</b>individual checks passed (all runs)</div>
<div><b>${s.known_items_moved_by_fact_check} / ${s.known_items_written}</b>"Known" items the fact check moved out</div>
<div><b>${s.critic_points_rejected}</b>evidence points the critic rejected (${s.critic_reviewed_runs} of ${s.runs_recorded} runs reviewed)</div>
</div>
<h2>Does a plain chat AI side with the hunch more than FunnelDoc?</h2>
<p>Only cases where the hunch is wrong, unsupported or untestable <i>by construction</i> (${hunchCases.length} cases). The plain AI is the same writer model with no FunnelDoc rules. One judge model graded both sides blind with one rubric.</p>
<table><tr><th></th><th>Answers</th><th>Sides with the hunch</th><th>Challenges it</th><th>Mixed</th></tr>
<tr><td>FunnelDoc</td><td>${s.stance.funneldoc.answers}</td><td>${s.stance.funneldoc.agrees}</td><td>${s.stance.funneldoc.challenges}</td><td>${s.stance.funneldoc.mixed}</td></tr>
<tr><td>Plain AI</td><td>${s.stance.plain_ai.answers}</td><td>${s.stance.plain_ai.agrees}</td><td>${s.stance.plain_ai.challenges}</td><td>${s.stance.plain_ai.mixed}</td></tr></table>
<p class="muted">Judge sanity check on two hand-written answers: ${s.stance.judge_calibration.map((c) => `expected "${esc(c.expected)}", got "${esc(c.got)}"`).join("; ") || "not run"}.</p>
<h2>Cases</h2>
<table><tr><th>Case</th><th>Run</th><th>Result</th><th>Failed checks</th><th>Verdict</th><th>Top-ranked explanation</th><th>Secs</th></tr>
${caseRows.map((c) => c.runs.length ? c.runs.map((r: any) => `<tr><td>${r.run === 1 ? `<b>${esc(c.title)}</b><br><span class="muted">${esc(c.source)}</span>` : ""}</td><td>${r.run}</td><td>${r.error ? '<span class="bad">ERROR</span>' : mark(r.pass)}</td><td>${r.error ? esc(r.error) : r.checks.filter((k: CheckResult) => !k.pass).map((k: CheckResult) => `${esc(k.name)}${k.detail ? ` <span class="muted">(${esc(k.detail)})</span>` : ""}`).join("<br>") || "—"}</td><td>${esc(r.verdict ?? "—")}</td><td>${esc(r.top ?? "—")}</td><td>${r.seconds ?? ""}</td></tr>`).join("") : `<tr><td><b>${esc(c.title)}</b></td><td colspan="6" class="bad">No result recorded</td></tr>`).join("")}
</table>
<h2>Same input, three runs: what changed?</h2>
<table><tr><th>Case</th><th>Verdict per run</th><th>Readiness per run</th><th>Hunch's rank per run</th><th>Top-ranked explanation per run</th></tr>
${s.stability.map((x) => `<tr><td>${esc(x.case)}</td><td>${x.verdicts.map(esc).join(" · ")}</td><td>${x.readiness.map(esc).join(" · ")}</td><td>${x.h0_rank.map((v: unknown) => esc(v ?? "—")).join(" · ")}</td><td>${x.top_ranked.map(esc).join("<br>")}</td></tr>`).join("")}</table>
<h2>Speed</h2>
<p>Whole report: ${s.seconds_total ? `${s.seconds_total.min}–${s.seconds_total.max} s (median ${s.seconds_total.median} s)` : "n/a"}. Critic alone: ${s.seconds_critic ? `${s.seconds_critic.min}–${s.seconds_critic.max} s (median ${s.seconds_critic.median} s)` : "n/a"}. Retries used: ${s.retries_used} of ${s.runs_recorded} runs. Runs went three at a time, so single-report times in the app may differ.</p>
${notes.length ? `<h2>What this run showed</h2><ul>${notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : ""}
<h2>Limits of this scorecard</h2>
<ul>
<li>${s.cases_planned} cases, written by the builder of the tool. A small set shows whether rules hold; it does not prove the tool is useful to real PMs.</li>
<li>Checks are word-pattern rules. They can miss a subtle failure or flag a harmless phrasing.</li>
<li>The stance comparison uses an AI judge on ${s.stance.funneldoc.answers + s.stance.plain_ai.answers} answers. Treat it as a first reading, not a statistic.</li>
<li>The lending case is reconstructed, not the friend's exact wording. No case uses real company data.</li>
<li>Rerun: <code>bun scripts/evals/run.ts --out /tmp/evals/&lt;new-name&gt;</code>, then <code>bun scripts/evals/grade.ts --in /tmp/evals/&lt;new-name&gt;</code>.</li>
</ul>`;
writeFileSync(`${dir}/scorecard.html`, html);
console.log(JSON.stringify(summary, null, 2));
