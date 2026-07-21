DO $$
BEGIN
  IF EXISTS (
    SELECT "assignment_id"
    FROM "lesson"
    WHERE "assignment_id" IS NOT NULL AND "deleted_at" IS NULL
    GROUP BY "assignment_id"
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Cannot enforce uq_lesson_assignment_active: duplicate active assignment bindings exist';
  END IF;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX "uq_lesson_assignment_active" ON "lesson" USING btree ("assignment_id") WHERE "lesson"."assignment_id" IS NOT NULL AND "lesson"."deleted_at" IS NULL;
--> statement-breakpoint
INSERT INTO "permission" (
  "id", "code", "resource", "action", "title", "description", "created_at", "updated_at"
)
VALUES
  ('permission:settings.read', 'settings.read', 'settings', 'read', '查看系统设置', '查看脱敏后的系统配置', now(), now()),
  ('permission:settings.write', 'settings.write', 'settings', 'write', '管理系统设置', '修改系统配置并测试服务连接', now(), now()),
  ('permission:credits.read', 'credits.read', 'credits', 'read', '查看积分流水', '查看用户积分余额和交易记录', now(), now()),
  ('permission:credits.write', 'credits.write', 'credits', 'write', '管理用户积分', '为用户发放或扣减积分', now(), now()),
  ('permission:tickets.read', 'tickets.read', 'tickets', 'read', '查看工单', '查看用户支持工单', now(), now()),
  ('permission:tickets.write', 'tickets.write', 'tickets', 'write', '处理工单', '回复工单并修改工单状态', now(), now()),
  ('permission:invite-codes.read', 'invite-codes.read', 'invite-codes', 'read', '查看邀请码', '查看邀请码及其使用情况', now(), now()),
  ('permission:invite-codes.write', 'invite-codes.write', 'invite-codes', 'write', '管理邀请码', '创建和删除邀请码', now(), now()),
  ('permission:payments.read', 'payments.read', 'payments', 'read', '查看支付记录', '查看订单和订阅记录', now(), now())
ON CONFLICT ("code") DO UPDATE SET
  "resource" = EXCLUDED."resource",
  "action" = EXCLUDED."action",
  "title" = EXCLUDED."title",
  "description" = EXCLUDED."description",
  "updated_at" = now();
--> statement-breakpoint
INSERT INTO "role" (
  "id", "name", "title", "description", "status", "is_system", "created_at", "updated_at", "sort"
)
VALUES (
  'role:admin', 'admin', '管理员', '系统管理员，可执行全部已注册管理操作', 'active', true, now(), now(), 1
)
ON CONFLICT ("name") DO UPDATE SET
  "title" = EXCLUDED."title",
  "description" = EXCLUDED."description",
  "status" = EXCLUDED."status",
  "is_system" = true,
  "sort" = EXCLUDED."sort",
  "updated_at" = now();
--> statement-breakpoint
INSERT INTO "role_permission" (
  "id", "role_id", "permission_id", "created_at", "updated_at", "deleted_at"
)
SELECT
  'role-permission:' || md5(r."id" || ':' || p."id"),
  r."id",
  p."id",
  now(),
  now(),
  NULL
FROM "role" r
JOIN "permission" p ON p."code" IN (
  'settings.read',
  'settings.write',
  'credits.read',
  'credits.write',
  'tickets.read',
  'tickets.write',
  'invite-codes.read',
  'invite-codes.write',
  'payments.read'
)
WHERE r."name" = 'admin' AND r."is_system" = true
ON CONFLICT ("role_id", "permission_id") DO UPDATE SET
  "deleted_at" = NULL,
  "updated_at" = now();
