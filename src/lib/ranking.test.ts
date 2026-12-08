import { test } from "node:test";
import assert from "node:assert/strict";
import { rankHypotheses, depthViolations } from "./ranking.ts";

const DATA = {
  change: "KYC completion fell from 61% to 43%",
  before: "",
  after: "",
  when: "",
  evidence: "Android declined more than iOS. Vendor latency unchanged.",
  context: "",
  userHypothesis: "",
};
const hyp = (id: string, f: string[], a: string[] = ["No contradictory evidence supplied yet."]) => ({
  id,
  name: id,
  evidence_for: f,
  evidence_against: a,
  falsified_if: "x",
});

test("a point from the user's input counts 3, an inferred point counts 1", () => {
  const r = rankHypotheses([hyp("H1", ["Something else entirely"]), hyp("H2", ["Android declined more than iOS"])], DATA);
  assert.deepEqual(r.map((h: any) => [h.id, h.rank_score]), [["H2", 3], ["H1", 1]]);
});
test("score is supporting minus contradicting", () => {
  const r = rankHypotheses([hyp("H1", ["Android declined more than iOS"], ["Vendor latency unchanged"])], DATA);
  assert.equal(r[0].rank_score, 0);
});
test("a point the critic rejected counts 0", () => {
  const hyps = [hyp("H1", ["Something else entirely"]), hyp("H2", ["Android declined more than iOS"])];
  const r = rankHypotheses(hyps, DATA, { H2: { for: [0], against: [] } });
  assert.deepEqual(r.map((h: any) => [h.id, h.rank_score]), [["H1", 1], ["H2", 0]]);
});
test("a draft with only 2 explanations fails the completeness check", () => {
  const v = depthViolations({ unknown: [{ item: "a", why: "b" }, { item: "c", why: "d" }], hypotheses: [hyp("H1", ["x"]), hyp("H2", ["y"])], next_check: { requires: ["a"], tests: ["H1"], unlocks: ["a", "b"] } });
  assert.equal(v.length, 1);
});
test("a thin input may leave evidence_for empty without failing the completeness check", () => {
  const v = depthViolations({ unknown: [{ item: "a", why: "b" }, { item: "c", why: "d" }], hypotheses: [hyp("H1", []), hyp("H2", []), hyp("H3", [])], next_check: { requires: ["a"], tests: ["H1"], unlocks: ["a", "b"] } });
  assert.deepEqual(v, []);
});
