# Strengthen the red-teaming

## Where the tool stands today (checked in the code)

- One AI model writes both sides: the case for each explanation and the case against it.
- The completeness check only counts items. It never reads them, so a made-up fact under "Known" is not caught by anything.
- No saved test set exists that shows the tool challenges a hunch better than a plain chat AI.

The plan closes these three gaps, in order of value for Saturday. Each step stands on its own, so any of them can be dropped.

## Step 1: Fact check on "Known" (no extra waiting time)

- After the AI writes the report, plain code checks every "Known" item against what the user typed.
- An item passes only if its numbers appear in the user's input (or in the before/after arithmetic the code did) and it shares enough of the user's own words.
- An item that fails is moved out of "Known" into "Assumed" with the note "Not found in what you provided".
- The report shows how many items were moved, so the check is visible.
- Honest limit: this is word and number matching. It catches invented facts; it does not understand meaning.

## Step 2: A second, independent critic

- A second AI model from a different maker reads the finished draft. Its only job is to attack it.
- For each explanation it must return: the strongest objection, any evidence point that does not come from the user's input, and whether the "what would prove this wrong" line can actually be tested.
- It may also name one rival explanation the first model missed.
- Code then acts on it: evidence points the critic rejects count zero in the ranking, and each explanation shows a short "Critic's objection" line.
- If the critic fails or times out, the report still appears, marked "Not independently reviewed".
- Cost: each report takes longer (my estimate is 20 to 60 seconds more; I will measure it) and uses more AI credits.

## Step 3: A saved test set with a scorecard

- About 10 fixed cases with a planted right answer, including:
  - your three acceptance tests from 29 August (for example: correlation must not appear under "Known"),
  - a made-up-fact trap,
  - a hunch that only restates the change,
  - a case where the user's text tries to give the AI instructions,
  - your friend's lending case and the built-in sample.
- Each case is run through the real tool and marked pass or fail by code, not by opinion.
- Each case is also run through the same AI with no FunnelDoc rules, to count how often a plain chat AI simply agrees with the hunch. This is the first real measurement of the "ChatGPT agrees with you" claim.
- Three cases are run three times each, to measure how often the ranking order changes between runs.
- Result: a one-page scorecard saved to your Files, with the misses listed as plainly as the passes.
- Cost: roughly an hour of running time and AI credits for about 40 runs.

## Step 4: Make the wording match

- The "How this report was produced" note lists the fact check and the critic.
- The page says "hypothesis red-teaming". It does not claim live data checks or verified causes.
- No number from the scorecard goes on the page unless you ask for it.

## Not in this plan

- Connections to Mixpanel, Amplitude or any analytics tool.
- Several AI models debating in rounds.
- Any return of payments, quotas or hospital mode.

## Optional ideas

- Fix the rating conflict found earlier: "Strong" needs at most one open unknown, while the completeness check demands at least two, so "Strong" can never appear.
- Turn the completeness check into a real gate: show a warning when the retry is still thin.

## Technical details

- `src/lib/investigate.functions.ts`: move the pipeline body into a plain function (input and key in, report out) so the test set can call it without sign-in; the server function keeps `requireSupabaseAuth` and calls it.
- New `src/lib/grounding.ts` (pure functions) with `src/lib/grounding.test.ts`: number and word tracing of "Known" items against the scrubbed input and the code's own arithmetic. Runs before `rankHypotheses`.
- New `src/lib/critic.server.ts`: one non-streamed call through the Lovable AI Gateway to a model from a different family than the writer, chosen from the gateway's current list at build time; fixed JSON shape, parsed defensively, hard timeout, failure returns "not reviewed".
- `rankHypotheses` takes the critic's rejected points and scores them 0; unit tests for that and for the existing ranking rule, which has none today.
- `scripts/evals/`: case files (input plus pass rules), a runner started as a background job that writes to `/tmp`, and a scorecard copied to `/mnt/documents`. Baseline runs use the same writer model with a bare prompt.
- `src/routes/index.tsx`: moved-items count, critic line per explanation, "Not independently reviewed" state, updated production note.
- `AGENTS.md`: one rule each for where grounding, the critic and the evals live.
