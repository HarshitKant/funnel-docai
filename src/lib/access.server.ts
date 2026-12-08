export type AccessState = {
  plan: "free";
  freeLimit: number;
  runsThisMonth: number;
  runsLeft: number;
  canRun: boolean;
  fullReport: boolean;
  cancelAtPeriodEnd: boolean;
  periodEnd: string | null;
  pastDue: boolean;
};

/**
 * Free model: anyone can run unlimited reports and receive the complete report,
 * without an account. Payments and sign-in are parked; a paid tier can be
 * reintroduced here later.
 */
export function computeAccess(): AccessState {
  return {
    plan: "free",
    freeLimit: Infinity,
    runsThisMonth: 0,
    runsLeft: Infinity,
    canRun: true,
    fullReport: true,
    cancelAtPeriodEnd: false,
    periodEnd: null,
    pastDue: false,
  };
}
