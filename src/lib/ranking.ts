// Pure, deterministic ranking and completeness rules (no imports) — shared by the server pipeline, evals and tests.

export type RankInput = {
  change: string;
  before: string;
  after: string;
  when: string;
  evidence: string;
  context: string;
  userHypothesis: string;
};

/** Evidence points the independent critic rejected, by hypothesis id (indices into evidence_for / evidence_against). */
export type Rejections = Record<string, { for: number[]; against: number[] }>;

const STOP = new Set(
  "the a an and or of to in on for with is are was were be been by at from as that this it its not no we our users user has have had but if than then into over per more less after before".split(
    " ",
  ),
);
const NO_CONTRA = "no contradictory evidence supplied yet";

export function tokens(s: string): Set<string> {
  return new Set(
    s
      .toLowerCase()
      .split(/[^a-z0-9%.]+/)
      .filter((w) => w.length > 2 && !STOP.has(w)),
  );
}

/**
 * Deterministic hypothesis ranking.
 * Each evidence item counts as "grounded" when it shares at least 2 meaningful
 * words (or a number) with what the user actually typed. Grounded items weigh 3,
 * ungrounded (model-inferred) items weigh 1. Score = for − against.
 * Points the independent critic rejected count 0.
 * The rule is fixed, but it counts sentences the AI wrote, so the order can differ between runs.
 * Ties break by id.
 */
export function rankHypotheses(hyps: any, data: RankInput, rejected: Rejections = {}) {
  if (!Array.isArray(hyps)) return hyps;
  const input = tokens(
    [data.change, data.before, data.after, data.when, data.evidence, data.context, data.userHypothesis].join(" "),
  );
  const grounded = (item: string) => {
    const t = [...tokens(String(item))].filter((w) => input.has(w));
    return t.length >= 2 || t.some((w) => /\d/.test(w) || w.length >= 6);
  };
  // A supporting point that only restates the headline change and recurs across 2+ hypotheses
  // doesn't tell explanations apart, so it scores 0.
  const change = tokens(data.change);
  const restatesHeadline = (item: string) => {
    const t = [...tokens(item)];
    const outside = t.filter((w) => !change.has(w) && !/\d/.test(w));
    return t.some((w) => change.has(w)) && outside.length <= 3;
  };
  const headlineCount = new Map<string, number>();
  for (const h of hyps) for (const e of Array.isArray(h?.evidence_for) ? h.evidence_for : []) {
    if (restatesHeadline(String(e))) headlineCount.set("x", (headlineCount.get("x") ?? 0) + 1);
  }
  const sharedHeadline = (headlineCount.get("x") ?? 0) >= 2;
  const tally = (items: any, drop: number[], isFor = false) => {
    const all = (Array.isArray(items) ? items : []).map(String);
    const list = all
      .filter((_, i) => !drop.includes(i))
      .filter((s) => !s.toLowerCase().includes(NO_CONTRA))
      .filter((s) => !(isFor && sharedHeadline && restatesHeadline(s)));
    const g = list.filter(grounded).length;
    return { grounded: g, inferred: list.length - g };
  };
  return hyps
    .map((h: any) => {
      const rej = rejected[String(h?.id)] ?? { for: [], against: [] };
      const f = tally(h?.evidence_for, rej.for, true);
      const a = tally(h?.evidence_against, rej.against);
      const score = 3 * f.grounded + f.inferred - (3 * a.grounded + a.inferred);
      const dropped = rej.for.length + rej.against.length;
      return {
        ...h,
        rank_score: score,
        rank_basis: `${f.grounded} supporting point${f.grounded === 1 ? "" : "s"} from your input, ${a.grounded} contradicting point${
          a.grounded === 1 ? "" : "s"
        } from your input, ${f.inferred + a.inferred} inferred${dropped ? `, ${dropped} rejected by the critic (count 0)` : ""}.`,
      };
    })
    .sort((x: any, y: any) => y.rank_score - x.rank_score || String(x.id).localeCompare(String(y.id)))
    .map((h: any, i: number) => ({ ...h, rank: i + 1 }));
}

/** Depth floor: returns the reasons a response is too thin, or an empty array. */
export function depthViolations(p: any): string[] {
  const v: string[] = [];
  const unknowns = Array.isArray(p.unknown) ? p.unknown : [];
  if (unknowns.length < 2) v.push("Provide at least 2 unknown items.");
  if (unknowns.some((u: any) => typeof u === "string" || !String(u?.why ?? "").trim()))
    v.push('Every unknown item needs a non-empty "why".');

  const hyps = Array.isArray(p.hypotheses) ? p.hypotheses : [];
  if (hyps.length < 3) v.push("Provide at least 3 genuinely competing hypotheses from different categories.");
  if (hyps.some((h: any) => !String(h?.falsified_if ?? "").trim()))
    v.push('Every hypothesis needs a concrete "falsified_if".');
  // evidence_for may be empty: the rulebook tells the AI to leave it empty rather than pad it with the headline change.
  if (!hyps.some((h: any) => Array.isArray(h?.evidence_for) && h.evidence_for.length))
    v.push('At least one hypothesis needs an "evidence_for" item drawn from the supplied evidence, if any exists.');
  if (hyps.some((h: any) => !(Array.isArray(h?.evidence_against) && h.evidence_against.length)))
    v.push('Every hypothesis needs "evidence_against" (use the no-contradiction sentence when none exists).');

  const nc = p.next_check ?? {};
  if (!(Array.isArray(nc.requires) && nc.requires.length))
    v.push('next_check needs a non-empty "requires" list.');
  if (!(Array.isArray(nc.tests) && nc.tests.length)) v.push('next_check needs a "tests" list.');
  if (!(Array.isArray(nc.unlocks) && nc.unlocks.length >= 2))
    v.push('next_check needs 2-3 "unlocks" lines.');

  return v;
}
