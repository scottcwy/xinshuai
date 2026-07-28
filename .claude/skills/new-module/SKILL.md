---
name: new-module
description: "Create a new business module with service layer and API routes following the ShipAny module pattern. Use when the user needs new backend functionality — a new service, a new data model, a new API. Triggers on: 'add a module for...', 'I need backend for...', 'create a service for...'"
argument-hint: "<module name and what it does>"
user-invocable: true
---

# New Module — $ARGUMENTS

Create a new module following the ShipAny module pattern.

## Step 1: Analyze Requirements

From "$ARGUMENTS", determine:
- **Module name** (lowercase, e.g., `projects`, `notifications`, `webhooks`)
- **What data it manages** — check if the existing dialect schema templates cover it, or if new tables are needed
- **CRUD operations** needed (create, list, get, update, delete)
- **Business logic** beyond CRUD (validation, side effects, cross-service calls)

## Step 2: Check Schema

The existing schema has 19 tables. Check if any can be reused:
- `post` + `taxonomy` — generic content system (can store any content type via `type` field)
- `config` — key-value settings
- `credit` — any point/balance system
- `order` — any purchase/transaction tracking
- `aiTask` — any async job tracking

If a new table is needed, update the corresponding tracked dialect schema templates:
`src/config/db/schema.postgres.ts`, `src/config/db/schema.sqlite.ts`, and
`src/config/db/schema.mysql.ts` as supported by the feature. `src/config/db/schema.ts`
is a generated, gitignored working copy. Never edit that generated file directly or
add a table only there. Follow the existing migration/schema workflow, then run
`pnpm db:setup` for the selected `DATABASE_PROVIDER` and the appropriate migration
or `pnpm db:push` command. A fresh checkout, CI, and `db:setup` must derive the
same Schema from the committed templates.

## Step 3: Create Service

Create `src/modules/<name>/service.ts`:

```typescript
import { eq, and, desc, isNull } from 'drizzle-orm';
import { getUuid } from '@/lib/hash';
import { db } from '@/core/db';
import { tableName } from '@/config/db/schema';

/**
 * Create a new <entity>.
 */
export async function create(params: {
  userId: string;
  // ... entity-specific fields
}) {
  const [result] = await db()
    .insert(tableName)
    .values({
      id: getUuid(),
      ...params,
    })
    .returning();
  return result;
}

/**
 * List <entities> for a user.
 */
export async function list(userId: string) {
  return db()
    .select()
    .from(tableName)
    .where(and(eq(tableName.userId, userId), isNull(tableName.deletedAt)))
    .orderBy(desc(tableName.createdAt));
}

/**
 * Get a single <entity> by ID.
 */
export async function getById(id: string) {
  const [result] = await db()
    .select()
    .from(tableName)
    .where(eq(tableName.id, id))
    .limit(1);
  return result;
}

/**
 * Update an <entity>.
 */
export async function update(id: string, data: Partial<NewTableName>) {
  const [result] = await db()
    .update(tableName)
    .set(data)
    .where(eq(tableName.id, id))
    .returning();
  return result;
}

/**
 * Soft-delete an <entity>.
 */
export async function remove(params: { userId: string; id: string }) {
  await db()
    .update(tableName)
    .set({ deletedAt: new Date() })
    .where(and(eq(tableName.id, params.id), eq(tableName.userId, params.userId)));
}
```

### Module Rules

1. **Only import from:** `@/core/`, `@/config/`, `@/lib/`, `drizzle-orm`
2. **Never import from** other modules — unless this module genuinely needs to trigger another module's logic (document why)
3. **Export pure functions** — no React, no route handlers, no middleware
4. **Use `getUuid()`** for IDs, `getSnowId()`/`getUniSeq()` for order-like sequential IDs
5. **Soft delete** via `deletedAt` field — don't hard-delete user data
6. **Transactions** for multi-table operations: `await db().transaction(async (tx) => { ... })`

## Step 4: Choose the API scope and create the API server route

Choose exactly one route boundary before writing handlers:

- Dashboard management: `src/routes/api/admin/<name>.ts` -> `/api/admin/<name>`.
- Current-user data: `src/routes/api/me/<name>.ts` -> `/api/me/<name>`.

Never create an unscoped API path. Handlers are named functions registered under
`server.handlers`, each receiving `{ request }` (a standard `Request`).

```typescript
import { createFileRoute } from '@tanstack/react-router';
import {
  requireCoursePermission,
  requirePermission,
} from '@/core/auth/session';
import { respData, respOk } from '@/lib/resp';
import * as service from '@/modules/<name>/service';

async function GET({ request }: { request: Request }) {
  // Global management resource: this checks active session, admin/teacher role,
  // and the concrete read permission on every request.
  const current = await requirePermission(request, '<name>.read');

  const data = await service.list(current.user.id);
  return respData(data);
}

async function POST({ request }: { request: Request }) {
  const current = await requirePermission(request, '<name>.write');

  const body = await request.json();
  // validate body...
  // For a course-scoped object, resolve courseId and call this instead:
  // await requireCoursePermission(request, courseId, '<name>.write');
  const result = await service.create({ userId: current.user.id, ...body });
  return respData(result);
}

async function DELETE({ request }: { request: Request }) {
  const current = await requirePermission(request, '<name>.write');

  const { searchParams } = new URL(request.url);
  const id = searchParams.get('id');
  if (!id) return respData(null);

  // Resolve the object and enforce its owner/course_teacher scope before delete.
  await service.remove({ userId: current.user.id, id });
  return respOk();
}

export const Route = createFileRoute('/api/admin/<name>')({
  server: { handlers: { GET, POST, DELETE } },
});
```

`requirePermission` delegates to `requireManagementRole`, which checks the
`admin`/`teacher` system-role boundary, and then checks the
concrete permission code. For course-scoped resources, use
`requireCoursePermission(request, courseId, permissionCode)` after resolving the
object; it checks the same role/code boundary plus the `course_teacher` binding.
For a `/api/me/<name>` route, use `requireActiveSessionUser` only as the identity
guard, then enforce `current.user.id` ownership and any course access on every
request. A login Session by itself is never sufficient.

For dynamic params, use `$param.ts` (read via `params.param` in the handler context); for catch-all, use `$.ts`.

## Step 5: Verify

1. Run `pnpm build` — must pass
2. Test with `pnpm dev` — verify the API responds correctly

## Step 6: Report

Tell the user:
- Module location: `src/modules/<name>/service.ts`
- API server route: `src/routes/api/admin/<name>.ts` → `/api/admin/<name>` or
  `src/routes/api/me/<name>.ts` → `/api/me/<name>` (methods available)
- Schema: which table(s) used or if new table needed
- Next steps: "Run `/new-page <description>` to add a dashboard view with i18n"

## Integration Patterns

If the module needs to interact with existing modules:

**Need credits?** Call `consume`/`grant` from `@/modules/credits/service`
**Need payment?** Don't — let the payment module call your module. Add a hook in `payment/service.ts` handleCheckoutSuccess.
**Need auth check?** Use the scoped session helper at the API route level, not in the service.
**Need permission check?** Use `requirePermission` or `requireCoursePermission` in the API route; do not call only `getSession` or a raw permission lookup.
