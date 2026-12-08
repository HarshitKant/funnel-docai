import { createServerFn } from "@tanstack/react-start";
import { computeAccess } from "./access.server";
import { InputSchema, runInvestigation } from "./investigate.server";

export const investigateMetricChange = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => InputSchema.parse(data))
  .handler(async ({ data }) => {
    const access = computeAccess();
    const { report } = await runInvestigation(data);

    return { ...report, locked: null, plan: access.plan };
  });
