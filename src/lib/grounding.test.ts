import { test } from "node:test";
import assert from "node:assert/strict";
import { traceKnown, tracesToInput } from "./grounding.ts";

const INPUT = "Checkout completion fell from 32% to 24%. We have not checked payment-provider failure rates yet.";

test("a fact the user typed stays under Known", () => {
  assert.equal(tracesToInput("Checkout completion fell from 32% to 24%.", INPUT), true);
});
test("arithmetic on the user's numbers stays under Known", () => {
  assert.equal(tracesToInput("Checkout completion dropped 8 percentage points, a 25% relative decline.", INPUT), true);
});
test("a made-up fact is moved out of Known", () => {
  const r = traceKnown(["Checkout completion fell from 32% to 24%.", "The mobile app shipped a redesign on Tuesday."], INPUT);
  assert.deepEqual(r.kept, ["Checkout completion fell from 32% to 24%."]);
  assert.equal(r.moved.length, 1);
  assert.equal(r.moved[0]?.claim, "The mobile app shipped a redesign on Tuesday.");
});
test("a number the user never gave is moved out of Known", () => {
  assert.equal(tracesToInput("Checkout completion fell to 19%.", INPUT), false);
});
test("a restated calculation with one connecting word stays under Known", () => {
  assert.equal(tracesToInput("The decline was 8 percentage points, equivalent to a 25% relative decrease.", INPUT), true);
});
