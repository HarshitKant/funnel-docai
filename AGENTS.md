<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

## Architecture rules
- Plan/quota logic lives only in `src/lib/access.server.ts` (`computeAccess`) — one source of truth for free vs Pro, used by every server fn.
- Report visibility is decided by `computeAccess.fullReport`; when restricted, sections are stripped server-side (`redactForFree` in investigate.functions.ts), so the temporary full-report switch never relies on UI-only gating.
- The report pipeline lives in `src/lib/investigate.server.ts` (`runInvestigation`, no sign-in or database); the server fn only adds auth, access and the run count — so the app and the evals exercise the same code.
- Deterministic report rules stay in import-free pure modules (`ranking.ts`, `grounding.ts`, `report-rules.ts`) — testable without a model; any rule change gets a unit test beside it.
- The independent critic (`src/lib/critic.server.ts`) must use a model from a different maker than the writer, on a zero-retention endpoint, and must never block a report — failure returns "not_reviewed".
- Evals live in `scripts/evals/` (`cases.ts`, `run.ts`, `grade.ts`): `run.ts` refuses to overwrite a results folder and `grade.ts` never calls a model — measured results stay reproducible; write results to `/tmp/evals/<name>`.
