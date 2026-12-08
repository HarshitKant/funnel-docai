import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { computeAccess } from "./access.server";
import { InputSchema, runInvestigation } from "./investigate.server";

/** Remove the paid sections so they never reach a free user's browser. */
function redactForFree(r: any) {
  const hyps = Array.isArray(r.hypotheses) ? r.hypotheses : [];
  const unk = Array.isArray(r.unknown) ? r.unknown : [];
  return {
    summary: r.summary,
    evidence_strength: r.evidence_strength,
    user_hypothesis_verdict: r.user_hypothesis_verdict ?? null,
    known: r.known,
    assumed: [],
    unknown: unk.slice(0, 1),
    hypotheses: hyps.slice(0, 1).map((h: any) => ({ id: h.id, name: h.name, rank: h.rank })),
    next_check: null,
    alternative_check: null,
    checklist: [],
    roadmap: [],
    how_produced: r.how_produced,
    locked: {
      hypotheses: hyps.length,
      unknown: Math.max(0, unk.length - 1),
      assumed: Array.isArray(r.assumed) ? r.assumed.length : 0,
      checklist: Array.isArray(r.checklist) ? r.checklist.length : 0,
      roadmap: Array.isArray(r.roadmap) ? r.roadmap.length : 0,
    },
  };
}

export const investigateMetricChange = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => InputSchema.parse(data))
  .handler(async ({ data, context }) => {
    // Plan + quota enforced on the server.
    const access = await computeAccess(context.supabase, context.userId, data.environment);
    if (!access.canRun) throw new Error("PAYMENT_REQUIRED");

    const { report } = await runInvestigation(data);

    // Count the run only after a successful answer.
    await context.supabase.from("investigation_runs").insert({ user_id: context.userId });

    const full = access.fullReport;
    return { ...(full ? { ...report, locked: null } : redactForFree(report)), plan: access.plan };
  });
