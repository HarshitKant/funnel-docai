import { describe, test } from "node:test";
import { strict as assert } from "node:assert";
import { computeAccess } from "./access.server.ts";

describe("free model without accounts", () => {
  test("anyone can run reports with no monthly limit", () => {
    const access = computeAccess();
    assert.equal(access.plan, "free");
    assert.equal(access.canRun, true);
    assert.equal(access.runsLeft, Infinity);
  });

  test("every visitor receives the complete report", () => {
    const access = computeAccess();
    assert.equal(access.fullReport, true);
  });
});
