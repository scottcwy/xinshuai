/**
 * 一次性历史数据修复：把 media_asset 中按 latin1 解析落库的中文文件名乱码恢复为 UTF-8。
 *
 * 用法：
 *   tsx scripts/with-env.ts tsx scripts/fix-media-filename-encoding.ts             # --dry-run（默认）
 *   tsx scripts/with-env.ts tsx scripts/fix-media-filename-encoding.ts --dry-run
 *   tsx scripts/with-env.ts tsx scripts/fix-media-filename-encoding.ts --apply
 *   tsx scripts/with-env.ts tsx scripts/fix-media-filename-encoding.ts --apply --out=json
 *
 * 约束（SPEC §4.2）：
 *   - 只更新 original_name / title，且仅限 decodeMultipartFilename 判定为乱码的行；
 *   - SELECT 与 UPDATE 均带 deleted_at IS NULL；
 *   - 原生 SQL（禁止 Drizzle 的 update API，避免触发 updated_at 的 $onUpdate 钩子）；
 *   - 不更新 updated_at、不写审计、不动其他表/对象存储；
 *   - 生产 --apply 必须由业务方二次明确批准。
 */

import { sql } from 'drizzle-orm';

import { decodeMultipartFilename } from '../src/modules/media/multipart';

type MediaAssetRow = {
  id: string;
  original_name: string | null;
  title: string | null;
};

type FieldName = 'original_name' | 'title';

type Change = {
  id: string;
  field: FieldName;
  before: string;
  after: string;
};

type CliOptions = {
  apply: boolean;
  outJson: boolean;
};

function parseArgs(argv: string[]): CliOptions {
  const apply = argv.includes('--apply');
  const outArg = argv.find((arg) => arg.startsWith('--out='));
  const outValue = outArg?.slice('--out='.length);
  if (outValue !== undefined && outValue !== 'json') {
    throw new Error('--out 仅支持 json');
  }
  return { apply, outJson: outValue === 'json' };
}

type ScriptDb = {
  all(query: unknown): Promise<MediaAssetRow[]>;
  run(query: unknown): Promise<void>;
  close(): Promise<void>;
};

function extractRows(result: unknown): MediaAssetRow[] {
  if (Array.isArray(result)) {
    // postgres-js 返回行数组；mysql2 返回 [rows, fields]
    if (result.length > 0 && Array.isArray(result[0])) {
      return result[0] as MediaAssetRow[];
    }
    return result as MediaAssetRow[];
  }
  const candidate = result as { rows?: unknown; columns?: unknown } | null;
  if (candidate && Array.isArray(candidate.rows)) {
    const rows = candidate.rows as unknown[];
    if (
      Array.isArray(candidate.columns) &&
      rows.length > 0 &&
      Array.isArray(rows[0])
    ) {
      const columns = candidate.columns as string[];
      return rows.map((row) =>
        Object.fromEntries(
          (row as unknown[]).map((value, index) => [columns[index], value])
        )
      ) as MediaAssetRow[];
    }
    return rows as MediaAssetRow[];
  }
  throw new Error('无法解析数据库查询结果');
}

// ─── Create DB connection based on provider（与 scripts/init-rbac.ts 同范式）───
async function createScriptDb(): Promise<ScriptDb> {
  const provider = process.env.DATABASE_PROVIDER || 'postgres';
  const url =
    process.env.DATABASE_URL ||
    (['sqlite', 'turso', 'd1'].includes(provider) ? 'file:data/local.db' : '');
  if (!url) throw new Error('DATABASE_URL is required');

  if (provider === 'postgres' || provider === 'postgresql') {
    const { drizzle } = await import('drizzle-orm/postgres-js');
    const postgres = (await import('postgres')).default;
    const client = postgres(url, { prepare: false, max: 1, idle_timeout: 10 });
    const db = drizzle({ client }) as any;
    return {
      all: (query) => db.execute(query).then(extractRows),
      run: (query) => db.execute(query),
      close: () => client.end(),
    };
  }

  if (provider === 'mysql') {
    const { drizzle } = await import('drizzle-orm/mysql2');
    const mysql = await import('mysql2/promise');
    const connection = await mysql.createConnection(url);
    const db = drizzle({ client: connection }) as any;
    return {
      all: (query) => db.execute(query).then(extractRows),
      run: (query) => db.execute(query),
      close: () => connection.end(),
    };
  }

  const { createClient } = await import('@libsql/client');
  const { drizzle } = await import('drizzle-orm/libsql');
  const client = createClient({ url });
  const db = drizzle({ client }) as any;
  return {
    all: (query) => db.all(query),
    run: (query) => db.run(query),
    close: () => Promise.resolve(),
  };
}

function collectChanges(rows: MediaAssetRow[]): Change[] {
  const changes: Change[] = [];
  for (const row of rows) {
    for (const field of ['original_name', 'title'] as const) {
      const before = row[field];
      if (typeof before !== 'string' || before.length === 0) continue;
      const after = decodeMultipartFilename(before);
      if (after === before) continue;
      changes.push({ id: row.id, field, before, after });
    }
  }
  return changes;
}

function printHumanReport(changes: Change[], scanned: number, apply: boolean) {
  for (const change of changes) {
    console.log(`[${change.id}] ${change.field}`);
    console.log(`  before: ${JSON.stringify(change.before)}`);
    console.log(`  after:  ${JSON.stringify(change.after)}`);
  }
  const changedRows = new Set(changes.map((change) => change.id)).size;
  const originalNameCount = changes.filter(
    (change) => change.field === 'original_name'
  ).length;
  const titleCount = changes.filter(
    (change) => change.field === 'title'
  ).length;
  console.log('');
  console.log(
    `扫描 ${scanned} 行，判定乱码 ${changes.length} 个字段（${changedRows} 行）`
  );
  console.log(
    `original_name: ${originalNameCount} 个；title: ${titleCount} 个`
  );
  console.log(
    apply ? '模式: --apply（已写入库）' : '模式: --dry-run（只读，未写库）'
  );
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const db = await createScriptDb();

  try {
    const rows = await db.all(
      sql`SELECT id, original_name, title FROM media_asset WHERE deleted_at IS NULL`
    );
    const changes = collectChanges(rows);

    if (options.apply) {
      console.log(
        '⚠️  --apply 会修改生产数据；请确认业务方已二次批准（SPEC §4.2）。'
      );
      for (const change of changes) {
        if (change.field === 'original_name') {
          await db.run(
            sql`UPDATE media_asset SET original_name = ${change.after} WHERE id = ${change.id} AND deleted_at IS NULL`
          );
        } else {
          await db.run(
            sql`UPDATE media_asset SET title = ${change.after} WHERE id = ${change.id} AND deleted_at IS NULL`
          );
        }
      }
    }

    if (options.outJson) {
      const changedRows = new Set(changes.map((change) => change.id)).size;
      console.log(
        JSON.stringify(
          {
            mode: options.apply ? 'apply' : 'dry-run',
            scanned: rows.length,
            changedRows,
            changes,
          },
          null,
          2
        )
      );
    } else {
      printHumanReport(changes, rows.length, options.apply);
    }
  } finally {
    await db.close();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
