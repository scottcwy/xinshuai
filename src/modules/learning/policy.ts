type LearningPolicyError = Error & { code: string };

function progressError(message: string): LearningPolicyError {
  const error = new Error(message) as LearningPolicyError;
  error.code = 'PROGRESS_INVALID';
  return error;
}

export type ProgressPayload = {
  completed?: boolean;
  positionSeconds?: number;
};

export function assertProgressPayload(input: unknown): ProgressPayload {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw progressError('学习进度请求体无效');
  }

  const record = input as Record<string, unknown>;
  const keys = Object.keys(record);
  const allowed = new Set(['completed', 'positionSeconds']);
  if (
    keys.length === 0 ||
    keys.some((key) => !allowed.has(key)) ||
    keys.every((key) => record[key] === undefined)
  ) {
    throw progressError('至少提交一个有效的进度字段');
  }

  if (record.completed !== undefined && typeof record.completed !== 'boolean') {
    throw progressError('completed 必须是 boolean');
  }

  if (record.positionSeconds !== undefined) {
    if (
      !Number.isInteger(record.positionSeconds) ||
      (record.positionSeconds as number) < 0
    ) {
      throw progressError('positionSeconds 必须是非负整数');
    }
  }

  return {
    ...(record.completed === undefined
      ? {}
      : { completed: record.completed as boolean }),
    ...(record.positionSeconds === undefined
      ? {}
      : { positionSeconds: record.positionSeconds as number }),
  };
}

export function assertPositionWithinDuration(
  positionSeconds: number,
  durationSeconds: number | null | undefined
) {
  if (!Number.isInteger(positionSeconds) || positionSeconds < 0) {
    throw progressError('positionSeconds 必须是非负整数');
  }

  if (
    durationSeconds === null ||
    durationSeconds === undefined ||
    !Number.isInteger(durationSeconds) ||
    durationSeconds < 0
  ) {
    if (positionSeconds !== 0) {
      throw progressError('媒体时长未知时 positionSeconds 只能为 0');
    }
    return;
  }

  if (positionSeconds > durationSeconds) {
    throw progressError('positionSeconds 不能超过媒体时长');
  }
}

/**
 * `updateLessonProgress` SQL 三态 upsert 语义的 JS 测试镜像（service.ts 以 SQL 为准）：
 * true → 置完成；false → 显式取消完成；undefined（position-only）→ 保持当前值。
 * 修改 SQL 语义时必须同步本函数与 `tests/backend/learning-progress-contract.test.mjs`。
 */
export function mergeCompleted(
  current: boolean,
  incoming: boolean | undefined
) {
  // R5：显式 false 取消完成；position-only（undefined）保持当前值。
  if (incoming === false) return false;
  return current || incoming === true;
}
