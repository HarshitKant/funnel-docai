// Pure fact check for the "Known" list (no imports) — shared by the server pipeline, evals and tests.
// It is word and number matching: it catches facts the user never typed; it does not understand meaning.

const STOP = new Set(
  "the a an and or of to in on for with is are was were be been by at from as that this it its not no we our users user has have had but if than then into over per more less which while when where there their they them these those also only about roughly around approximately between during same period since each both".split(
    " ",
  ),
);

// Words that only describe a change or its timing. They carry no fact of their own, so they are not counted.
const NEUTRAL = new Set(
  "fell fall fallen drop dropped drops decline declined declines decreased decrease increased increase rose rise went moved changed change changes shift shifted lower higher down percent percentage point points relative absolute rate rates value values metric before after preceded followed following began started start happened occurred remained stayed stable flat steady week weeks month months day days time".split(
    " ",
  ),
);

const NUM_RE = /\d+(?:\.\d+)?/g;

function numbers(s: string): number[] {
  return (s.replace(/(\d),(?=\d{3})/g, "$1").match(NUM_RE) ?? []).map(Number).filter(Number.isFinite);
}

function words(s: string): string[] {
  return s
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((w) => w.length > 3 && !STOP.has(w) && !NEUTRAL.has(w));
}

const stem = (w: string) => w.slice(0, 5);

/** Numbers the user gave, plus plain arithmetic on them (differences, relative changes, per-10,000 examples). */
function allowedNumbers(inputText: string): { direct: number[]; derived: number[] } {
  const direct = [...new Set(numbers(inputText))].slice(0, 40);
  const derived: number[] = [10000];
  for (const a of direct) {
    derived.push(a * 100);
    for (const b of direct) {
      if (a === b) continue;
      derived.push(Math.abs(a - b));
      if (b !== 0) derived.push(Math.abs(((a - b) / b) * 100));
    }
  }
  return { direct, derived };
}

export type MovedItem = { claim: string; caveat: string; moved: true };

export const MOVED_CAVEAT = "Not found in what you provided — moved out of Known by an automatic check.";

/** Does one Known item trace back to the user's own input? */
export function tracesToInput(item: string, inputText: string): boolean {
  const { direct, derived } = allowedNumbers(inputText);
  const numsOk = numbers(item).every(
    (n) => direct.some((d) => Math.abs(d - n) <= 0.05) || derived.some((d) => Math.abs(d - n) <= 0.5),
  );
  if (!numsOk) return false;
  const content = words(item);
  if (!content.length) return true;
  const inputStems = new Set(words(inputText).map(stem));
  const matched = content.filter((w) => inputStems.has(stem(w))).length;
  // A plain arithmetic restatement ("an 8-point fall, equivalent to 25%") may carry one connecting word of its own.
  if (numbers(item).length > 0 && content.length - matched <= 1) return true;
  return matched / content.length >= 0.5;
}

/** Split the AI's Known list into items that trace to the input and items that do not. */
export function traceKnown(known: unknown, inputText: string): { kept: string[]; moved: MovedItem[] } {
  const kept: string[] = [];
  const moved: MovedItem[] = [];
  for (const raw of Array.isArray(known) ? known : []) {
    const item = String(raw).trim();
    if (!item) continue;
    if (tracesToInput(item, inputText)) kept.push(item);
    else moved.push({ claim: item, caveat: MOVED_CAVEAT, moved: true });
  }
  return { kept, moved };
}
