# Finish Core Flows Implementation Plan

> **For agentic workers:** Execute inline in this worktree. Do not commit, push, or create a PR without explicit user approval. Every behavior change follows RED -> GREEN -> REFACTOR.

**Goal:** Close the five unfinished product modules, their directly related P0/P1/P2 release gaps, and restore all repository quality gates.

**Architecture:** Keep the existing TanStack Start route -> module service -> Drizzle schema boundaries. Derive dashboard and progress state from existing facts, use course-scoped authorization for teacher operations, keep audit writes in the same transaction as business writes, and make public pages consume the existing public content APIs through route-level loaders or shared query adapters rather than parallel request layers.

**Tech Stack:** TanStack Start/Router/Query/Form, React 19, TypeScript, Drizzle ORM, Zod, Base UI, Node test runner, Playwright.

## Global Constraints

- Baseline is committed `main` HEAD `e662190`; the source worktree's dirty files are excluded.
- Work only in `/Users/macbookpro/Documents/星枢AI/shipany-tanstack-finish-core-flows` on `codex/finish-core-flows`.
- No mock data, fake realtime counts, placeholder completion, second request layer, or client imports from `src/modules/*`.
- Preserve the existing PostgreSQL/MySQL/SQLite schema parity and add reversible tracked migrations for schema changes.
- All teacher access to course-owned resources is course-scoped; stable 401/403/404/409 behavior stays explicit.
- Business writes and their audit records share one transaction.
- Do not implement P3 marketing claims or invent contracts for copy/bulk operations.
- Do not commit, push, or create a PR without explicit approval.

---

### Task 1: Baseline Quality Gate and Plan

**Files:**

- Create: `docs/minipowers/plans/2026-07-28-finish-core-flows.md`
- Inspect: `package.json`, `tests/**/*.test.*`, generated Paraglide and route-tree outputs

**Interfaces:**

- Produces a recorded baseline for every later task.

- [ ] Run `pnpm build` once to generate Paraglide and TanStack Router artifacts.
- [ ] Run TypeScript, backend, root contract tests, build, and `git diff --check`.
- [ ] Record exact pre-existing failures; do not weaken or delete tests to hide them.

### Task 2: Remove the Unscoped Assignment Collection

**Files:**

- Delete: `src/routes/api/admin/assignments.ts`
- Modify: `tests/backend/assignment-workflow-routes-contract.test.mjs`
- Modify: `tests/backend/frozen-api-matrix.test.mjs`
- Modify: `docs/backend/API.md`, `docs/backend/SECURITY.md`

**Interfaces:**

- Keeps `GET/POST /api/admin/courses/:courseId/assignments` as the only collection boundary.
- Keeps assignment-id routes resolving the owning course before authorization.

- [ ] RED: assert the global route file is absent and course-scoped collection remains.
- [ ] GREEN: remove the route and any dead callers.
- [ ] Verify assignment route, admin UI, frozen matrix, and legacy-surface tests.

### Task 3: Course Draft/Publish Lifecycle and Audit

**Files:**

- Modify: `src/config/db/schema.{postgres,mysql,sqlite}.ts`
- Create: `src/modules/courses/lifecycle-service.ts`
- Modify: `src/modules/courses/content-service.ts`, `src/modules/courses/service.ts`
- Modify/Create: course lifecycle API routes under `src/routes/api/admin/courses/`
- Create: tracked migration and rollback artifacts under `src/config/db/migrations/`
- Modify: course backend and Dashboard contract tests

**Interfaces:**

- A published snapshot is immutable to ordinary PATCH/structure/teacher writes.
- Draft mutations carry an optimistic version; publish atomically promotes a validated snapshot.
- `unpublish` hides the public version without deleting history; `republish` promotes the current validated draft.
- Course update, soft delete, structure mutation, reorder, and teacher replacement emit audit rows in the same transaction.

- [ ] RED: published records cannot change through legacy write paths; audit is required.
- [ ] RED: draft conflict returns `409 VERSION_CONFLICT`; unpublish/republish preserve history.
- [ ] GREEN: add the minimum snapshot/draft model and lifecycle service.
- [ ] GREEN: route all course writes through lifecycle rules and transactional audit.
- [ ] Verify all three dialect schemas, migrations, authorization, public visibility, and Dashboard mutation behavior.

### Task 4: Learner Assignment Contract

**Files:**

- Modify: `src/modules/learning/service.ts`, `src/modules/submissions/service.ts`
- Modify: learner assignment/submission/review API routes under `src/routes/api/me/`
- Modify: `src/components/learner/assignment-workspace.tsx` and learner route adapters
- Modify: learner and assignment backend/contract tests
- Modify: `docs/specs/teacher-assignment-workflow-learner-handoff.md`

**Interfaces:**

- Lesson detail returns ordered M:N assignments, not legacy `lesson.assignmentId` as the authoritative relation.
- Assignment metadata exposes the published version, safe `contentDoc` projection, and version attachments.
- Submission requires `expectedAssignmentVersionId`; stale or unavailable versions fail with stable conflicts.
- Learner review history includes `feedbackDoc` plus text fallback and excludes invalidated reviews.

- [ ] RED: lesson with multiple assignment bindings returns all active assignments in stable order.
- [ ] RED: stale version submission fails; current version succeeds and records immutable version facts.
- [ ] RED: learner can read version attachments and rich review feedback only within owner/access boundaries.
- [ ] GREEN: extend service projections, request validation, download authorization, and UI rendering.
- [ ] Verify historical reads, scheduling, late state, attachment limits, 401/403/404/409, and compatibility migration behavior.

### Task 5: Dashboard Overview

**Files:**

- Create: `src/modules/dashboard/service.ts`
- Create: `src/routes/api/admin/dashboard/overview.ts`
- Modify: `src/routes/admin/index.tsx`
- Create/Modify: backend and Dashboard overview contract tests

**Interfaces:**

- `GET /api/admin/dashboard/overview` requires `admin.access` plus the concrete read permissions needed by each projection.
- Seven metrics are defined from database facts with documented time/visibility semantics; unavailable permissions do not leak counts.
- Storage stays sourced from `/api/admin/storage/capacity` and is not duplicated in overview aggregation.

- [ ] RED: freeze the exact response schema, permission behavior, and query fact sources.
- [ ] GREEN: implement one aggregation service and route.
- [ ] GREEN: replace contract labels with real values and shared loading/error/retry states.
- [ ] Verify no backend imports in Dashboard code and no N+1 query pattern.

### Task 6: Learner Progress Administration

**Files:**

- Create: `src/modules/progress/admin-service.ts`
- Create: `src/routes/api/admin/learner-progress.ts`
- Modify: `src/routes/admin/learner-progress.tsx`
- Create: progress adapters and contract tests

**Interfaces:**

- Paginated filters: learner search, `courseId`, derived status; stable ordering by last activity then IDs.
- Facts come from course access, course structure, lesson/video progress, submissions, and current non-invalidated reviews.
- Derived states are functions, not persisted workflow flags.
- Admin sees authorized scope; teachers see only bound courses.

- [ ] RED: freeze filters, pagination, state derivation, teacher scope, and empty-history behavior.
- [ ] GREEN: implement aggregation and route with bounded queries.
- [ ] GREEN: implement the real table/filter UI and shared states.
- [ ] Verify permission, pagination, filter, 401/403/404, and no-data behavior.

### Task 7: Audited Service Configuration

**Files:**

- Modify: `src/modules/config/service.ts`
- Modify: `src/routes/api/admin/config.ts`, `src/routes/api/admin/config/custom.ts`
- Modify: `src/routes/admin/settings.tsx`
- Create/Modify: config backend and Dashboard contract tests

**Interfaces:**

- Reuse the existing fixed setting registry, protected-key list, secret encryption/masking, and custom-key validator.
- Save functions accept actor/request audit context and write redacted before/after key metadata, never secret values.
- Fixed and custom writes are transactional and invalidate cache only after success.

- [ ] RED: protected keys cannot be written, secrets never enter responses/audit, and changes are audited transactionally.
- [ ] GREEN: add audit-aware save boundaries and fixed/custom forms using existing settings metadata via an API-safe schema.
- [ ] Verify failed writes preserve input, successful writes refresh queries, and client code imports no server modules.

### Task 8: Academy and Public CMS Consumption

**Files:**

- Modify: public routes and blocks for home, academy, portfolio, team, about, contact, navigation, and footer
- Create: shared public-content client adapters/types under `src/lib/` or `src/components/staraigc/`
- Modify: public page and CMS contract tests

**Interfaces:**

- `/academy` consumes `/api/public/courses` and links into the current site's course/learning flow.
- Route loaders fetch public documents once per page boundary; child components receive normalized data.
- Public content APIs remain the only production source; static content is restricted to explicit unavailable/error fallback copy, not published records.

- [ ] RED: published/active API data drives every named public surface and inactive/unpublished records disappear.
- [ ] RED: academy has loading, empty, failure/retry, stable SEO, and no external academy default.
- [ ] GREEN: add shared normalization and wire route loaders/blocks without duplicate request layers.
- [ ] Verify SSR output, responsive layouts, public error states, and public media projections.

### Task 9: Inquiry Submission

**Files:**

- Modify: `src/components/staraigc/contact-form.tsx`, contact page wiring
- Modify: public config/site-content projection only if Turnstile public site key is not already exposed safely
- Modify: inquiry frontend/backend contract and Playwright tests

**Interfaces:**

- Submit `serviceId`, validated fields, and `turnstileToken` to `POST /api/public/inquiries`.
- Mailto remains an explicit fallback after API failure, never the primary success path.

- [ ] RED: successful API submission reaches the inquiry contract; missing/invalid Turnstile and rate limits render retryable errors.
- [ ] GREEN: integrate Turnstile lifecycle, mutation state, form retention, and accessible success/error feedback.
- [ ] Verify no token persistence/logging and no duplicate submission while pending.

### Task 10: Remove Unsupported Template Business

**Files:**

- Modify/Delete: `/pricing`, settings billing/payments/credits, invite redemption, generic subscription/payment/credit routes and navigation
- Preserve: offline `course-orders` routes, modules, permissions, and Dashboard pages
- Modify: route-surface, frozen API matrix, roadmap, and navigation tests

**Interfaces:**

- Generic subscription, credits, invite, and online course checkout are absent from public/user navigation and route surface.
- Offline course orders remain fully functional and separately named.

- [ ] RED: unsupported route files and navigation entries are absent while course orders remain.
- [ ] GREEN: remove dead pages/APIs/services/config entries and callers in dependency order.
- [ ] Verify auth registration has no invite gate and no request targets a deleted `/api/user/*` route.

### Task 11: P2 Course Operations and Media Job History

**Files:**

- Modify/Create: chapter/lesson PATCH, DELETE, reorder routes and course list query filters
- Modify: `src/modules/courses/content-service.ts`, `src/routes/admin/courses/*`
- Modify: `src/modules/media/management-service.ts`
- Create: `src/routes/api/admin/media-jobs/index.ts`
- Modify: `src/routes/admin/media-tasks.tsx`
- Create/Modify: course/media backend and Dashboard tests

**Interfaces:**

- Chapter/lesson writes use optimistic conflict fields, course scope, published-draft rules, and transaction audit.
- Course list supports bounded `search`, publication/access filters, pagination, and stable ordering.
- Media jobs list supports bounded pagination and allowlisted status/kind/asset filters; detail/retry contracts remain unchanged.
- Copy/bulk operations remain explicitly deferred because no stable contract exists.

- [ ] RED: freeze mutation bodies, conflicts, reorder invariants, filters, and teacher scope.
- [ ] GREEN: implement services/routes/UI using existing query and table patterns.
- [ ] Verify failed mutations preserve UI input, conflicts reload, and every write invalidates affected queries.

### Task 12: Documentation, Playwright, and Completion Audit

**Files:**

- Modify: `docs/backend/API.md`, `SECURITY.md`, `ROADMAP.md`
- Modify: `docs/dashboard/BACKEND-BLOCKERS.md`, `docs/FRONTEND.md`
- Modify: learner handoff and deployment/smoke documentation where behavior changed
- Create/Modify: Playwright tests and configuration in this worktree

**Interfaces:**

- Documentation describes current implemented behavior, not intent.
- External R2/Worker/Cookie/backup/playback-log checks remain explicitly unverified until real-environment evidence exists.

- [ ] Run targeted tests after every task and preserve RED/GREEN evidence in command output.
- [ ] Run `rtk pnpm exec tsc --noEmit --pretty false`.
- [ ] Run `rtk pnpm test:backend`.
- [ ] Run `rtk pnpm exec tsx --test tests/*.test.ts tests/*.test.mjs`.
- [ ] Run relevant Playwright suites against a local development server.
- [ ] Run `rtk pnpm build`, `rtk git diff --check`, and `rtk git status --short`.
- [ ] Audit every objective requirement against source, tests, runtime evidence, and documentation before declaring completion.

## Migration Risks

- A course snapshot model touches three SQL dialects and existing published rows; migration must backfill one immutable published snapshot without changing visibility.
- Removing legacy template routes can expose generated route-tree or message-key dependencies; remove callers before dead implementation and regenerate artifacts through build.
- Learner M:N migration must preserve historical submission/review reads even if old lessons have only `assignment_id` populated.
- Public CMS SSR must not import server modules into client bundles or issue duplicate browser requests after hydration.
- Progress aggregation can become unbounded; pagination and batch loading are acceptance requirements, not later optimization.

## Deferred by Explicit Contract

- Course copy and bulk operations: deferred until a stable product contract exists.
- Production R2/Worker/Cookie/backup/playback access-log evidence: requires the real deployment environment; only smoke/rehearsal tooling and accurate documentation are in repository scope.
- P3 marketing metrics, case content, and business claims: outside this project task.
