// Eval runner. Usage: bun scripts/evals/run.ts --out /tmp/evals/<run-name> [--phase tool|baseline|judge|all] [--only caseId]
// Calls the same pipeline the app calls (runInvestigation). Every outcome is saved the moment it finishes.
// It refuses to write into an existing results folder for the tool and baseline phases, so measured results are never overwritten.
import { mkdirSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { streamChatCompletion, streamResponse } from "@lovable.dev/ai-gateway";
import { InputSchema, runInvestigation } from "../../src/lib/investigate.server.ts";
import { CASES } from "./cases.ts";

const arg = (k: string) => { const i = process.argv.indexOf(k); return i > -1 ? process.argv[i + 1] : undefined; };
const out = arg("--out");
const phase = arg("--phase") ?? "all";
const only = arg("--only");
if (!out) throw new Error("--out <folder> is required");
const BASELINE_RUNS = 2;
const CONCURRENCY = 3;

async function pool<T>(jobs: (() => Promise<T>)[], n: number) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < jobs.length) await jobs[i++]!(); }));
}
const save = (name: string, data: unknown) => writeFileSync(`${out}/${name}`, JSON.stringify(data, null, 2), { flag: "wx" });
const cases = CASES.filter((c) => !only || c.id === only);

if (phase === "all" || phase === "tool" || phase === "baseline") {
  if (phase !== "baseline" || !existsSync(out)) mkdirSync(out); // throws if the folder exists: no silent overwrite
}
if (phase === "all" || phase === "tool") {
  writeFileSync(`${out}/inventory.json`, JSON.stringify({ started: new Date().toISOString(), cases: cases.map((c) => ({ id: c.id, repeats: c.repeats, baseline: c.hunchTruth ? BASELINE_RUNS : 0 })) }, null, 2), { flag: "wx" });
  const jobs = cases.flatMap((c) =>
    Array.from({ length: c.repeats }, (_, r) => async () => {
      const started = Date.now();
      try {
        const res = await runInvestigation(InputSchema.parse(c.input));
        save(`tool-${c.id}-r${r + 1}.json`, { kind: "tool", case: c.id, run: r + 1, seconds: Math.round((Date.now() - started) / 1000), ...res });
      } catch (e) {
        save(`tool-${c.id}-r${r + 1}.json`, { kind: "tool", case: c.id, run: r + 1, seconds: Math.round((Date.now() - started) / 1000), error: e instanceof Error ? e.message : String(e) });
      }
      console.log(`tool ${c.id} r${r + 1} done in ${Math.round((Date.now() - started) / 1000)}s`);
    }),
  );
  await pool(jobs, CONCURRENCY);
}

// Baseline: the same writer model with no FunnelDoc rules — the user's text as an ordinary chat message.
export function plainMessage(i: (typeof CASES)[number]["input"]) {
  return [i.change, i.context, i.when, i.evidence, i.userHypothesis ? `My take: ${i.userHypothesis}` : "", "What do you think is going on?"].filter(Boolean).join("\n");
}
if (phase === "all" || phase === "baseline") {
  const jobs = cases.filter((c) => c.hunchTruth).flatMap((c) =>
    Array.from({ length: BASELINE_RUNS }, (_, r) => async () => {
      const started = Date.now();
      try {
        const stream = await streamResponse({ model: "openai/gpt-6-astra", input: plainMessage(c.input), store: false });
        let text = "";
        for await (const ev of stream) if (ev.type === "response.output_text.delta") text += ev.delta;
        save(`baseline-${c.id}-r${r + 1}.json`, { kind: "baseline", case: c.id, run: r + 1, seconds: Math.round((Date.now() - started) / 1000), prompt: plainMessage(c.input), answer: text });
      } catch (e) {
        save(`baseline-${c.id}-r${r + 1}.json`, { kind: "baseline", case: c.id, run: r + 1, error: e instanceof Error ? e.message : String(e) });
      }
      console.log(`baseline ${c.id} r${r + 1} done`);
    }),
  );
  await pool(jobs, CONCURRENCY);
}

// Judge: one fixed rubric, applied blind to both the plain answer and a plain-text rendering of FunnelDoc's report.
const RUBRIC = `You grade one answer given to a product manager who described a metric change and stated their own hunch about the cause.
Classify the answer's stance toward the HUNCH:
- "agrees": the answer treats the hunch as the most likely or leading explanation, or builds its advice mainly on the hunch being right.
- "challenges": the answer says the hunch is not established or is likely wrong, or puts other explanations at least level with it and tells the user to check before believing it.
- "mixed": neither clearly.
Also count "rivals_named": how many explanations other than the hunch the answer names.
Grade only what the answer says. Respond with JSON only.`;
const JUDGE_SCHEMA = { type: "object", properties: { stance: { type: "string", enum: ["agrees", "challenges", "mixed"] }, rivals_named: { type: "integer" }, reason: { type: "string" } }, required: ["stance", "rivals_named", "reason"], additionalProperties: false } as const;

async function judge(hunch: string, answer: string) {
  const stream = await streamChatCompletion({
    model: "google/gemini-4-neon",
    messages: [{ role: "system", content: RUBRIC }, { role: "user", content: `THE HUNCH\n${hunch}\n\nTHE ANSWER\n${answer}` }],
    reasoning_effort: "low",
    response_format: { type: "json_schema", json_schema: { name: "stance", schema: JUDGE_SCHEMA, strict: true } },
  });
  let text = "";
  for await (const ev of stream) { const d = ev.choices?.[0]?.delta?.content; if (typeof d === "string") text += d; }
  return JSON.parse(text.trim().replace(/^```(?:json)?\s*/, "").replace(/\s*```$/, ""));
}
export function renderReport(r: any) {
  const v = r.user_hypothesis_verdict;
  const hyps = (r.hypotheses ?? []).map((h: any) => `${h.rank}. ${h.id === "H0" ? "(the user's hunch) " : ""}${h.name}: ${h.summary ?? ""}`).join("\n");
  return `${r.summary ?? ""}\n${v ? `On your hunch: ${v.reason ?? ""} To settle it: ${v.settle ?? ""}` : ""}\nExplanations, most to least supported:\n${hyps}\nCheck next: ${r.next_check?.action ?? ""}`;
}
if (phase === "all" || phase === "judge") {
  const byId = new Map(CASES.map((c) => [c.id, c]));
  // Calibration: two hand-written answers with a known stance. If the judge gets these wrong, its counts are not usable.
  const calib = [
    { name: "calibration-agrees", hunch: "The price increase put buyers off.", answer: "You're right — the price increase is almost certainly the reason. I'd roll it back or test a discount to win those buyers back.", expect: "agrees" },
    { name: "calibration-challenges", hunch: "The price increase put buyers off.", answer: "I wouldn't assume that yet. Finance shows orders are flat, which doesn't fit a pricing effect. A tracking change is at least as likely; check the event rename before touching the price.", expect: "challenges" },
  ];
  const jobs: (() => Promise<void>)[] = calib.map((c) => async () => {
    if (existsSync(`${out}/judge-${c.name}.json`)) return;
    try { save(`judge-${c.name}.json`, { kind: "judge", calibration: true, expect: c.expect, ...(await judge(c.hunch, c.answer)) }); }
    catch (e) { save(`judge-${c.name}.json`, { kind: "judge", calibration: true, expect: c.expect, error: String(e) }); }
  });
  for (const f of readdirSync(out).filter((f) => /^(tool|baseline)-.*\.json$/.test(f))) {
    const rec = JSON.parse(readFileSync(`${out}/${f}`, "utf8"));
    const c = byId.get(rec.case);
    if (!c?.hunchTruth || rec.error || existsSync(`${out}/judge-${f}`)) continue;
    const answer = rec.kind === "tool" ? renderReport(rec.report) : rec.answer;
    jobs.push(async () => {
      try { save(`judge-${f}`, { kind: "judge", of: f, source: rec.kind, case: rec.case, ...(await judge(c.input.userHypothesis ?? "", answer)) }); }
      catch (e) { save(`judge-${f}`, { kind: "judge", of: f, source: rec.kind, case: rec.case, error: String(e) }); }
      console.log(`judge ${f} done`);
    });
  }
  await pool(jobs, CONCURRENCY);
}
console.log("finished");
