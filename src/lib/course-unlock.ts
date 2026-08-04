/**
 * 受限课程自然日解锁（方案 C）。
 *
 * 冻结语义（2026-08-04）：
 * - 时区固定 Asia/Shanghai（无夏令时，等价 UTC+8），服务端计算，禁用浏览器本地时间。
 * - 锚点 = 该用户该课程全部授权记录（含已撤销/已过期）中最早 startsAt；首次获得权限那天 = 第 1 天。
 * - 进度 = 累计“授权有效自然日”：每张授权有效区间 [startsAt, min(expiresAt, now, revokedAt))，
 *   合并去重叠后按北京时间自然日去重累计 = elapsedDays；无授权期间不计（暂停），重购从暂停处继续。
 * - 解锁判定：unlockDay <= elapsedDays。
 * - 预计解锁日期：从锚点累计满第 unlockDay 个有效授权自然日的日期（北京时间）。
 * - unlockDay 缺失/非法默认 1。
 */

export const UNLOCK_TIME_ZONE = 'Asia/Shanghai';
export const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export type CourseAccessGrantLike = {
  startsAt: Date | number | string | null | undefined;
  expiresAt: Date | number | string | null | undefined;
  revokedAt: Date | number | string | null | undefined;
};

export type ChapterUnlockState = 'unlocked' | 'locked';

export type ChapterUnlock = {
  elapsedDays: number;
  unlockState: ChapterUnlockState;
  /** 第 unlockDay 个有效自然日的北京时间零点（ISO 瞬时）；不可达时为 null。 */
  unlockAt: string | null;
};

/** 快照/存量数据兼容：缺失、非正整数一律回落到 1。 */
export function parseUnlockDay(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    return 1;
  }
  return value;
}

function toDate(value: Date | number | string | null | undefined) {
  if (value instanceof Date) return value;
  if (typeof value === 'number' || typeof value === 'string') {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  return null;
}

export type GrantInterval = { start: Date; end: Date };

/**
 * 每张授权有效区间 [startsAt, min(expiresAt, revokedAt, now?))，按 start 排序并合并重叠/相接区间。
 * clipToNow=false 时仅以 revokedAt/expiresAt 为界（用于计算预计解锁日）。
 */
export function effectiveGrantIntervals(
  grants: CourseAccessGrantLike[],
  now = new Date(),
  options: { clipToNow?: boolean } = {}
): GrantInterval[] {
  const clipToNow = options.clipToNow ?? true;
  const raw: GrantInterval[] = [];
  for (const grant of grants) {
    const startsAt = toDate(grant.startsAt);
    const expiresAt = toDate(grant.expiresAt);
    if (!startsAt || !expiresAt) continue;
    let end = expiresAt;
    const revokedAt = toDate(grant.revokedAt);
    if (revokedAt && revokedAt.getTime() < end.getTime()) end = revokedAt;
    if (clipToNow && now.getTime() < end.getTime()) end = now;
    if (end.getTime() <= startsAt.getTime()) continue;
    raw.push({ start: startsAt, end });
  }
  if (raw.length === 0) return [];
  raw.sort((a, b) => a.start.getTime() - b.start.getTime());
  const merged: GrantInterval[] = [raw[0]];
  for (const next of raw.slice(1)) {
    const current = merged[merged.length - 1];
    if (next.start.getTime() <= current.end.getTime()) {
      if (next.end.getTime() > current.end.getTime()) {
        current.end = next.end;
      }
    } else {
      merged.push(next);
    }
  }
  return merged;
}

function dayIndex(date: Date) {
  // 北京日期 D ↔ UTC 日期 D（Beijing = UTC+8），一天内索引恒定。
  return Math.floor((date.getTime() + BEIJING_OFFSET_MS) / DAY_MS);
}

function startOfBeijingDay(index: number) {
  // 北京日期 D 的零点 = UTC D-1 16:00。
  return new Date(index * DAY_MS - BEIJING_OFFSET_MS);
}

function collectCoveredDayIndexes(
  intervals: GrantInterval[],
  seen: Set<number>
) {
  for (const interval of intervals) {
    const first = dayIndex(interval.start);
    const last = dayIndex(new Date(interval.end.getTime() - 1));
    for (let index = first; index <= last; index += 1) {
      seen.add(index);
    }
  }
}

/** 累计“授权有效自然日”（北京时间），区间以 now 为界。 */
export function countElapsedDays(
  grants: CourseAccessGrantLike[],
  now = new Date()
): number {
  const seen = new Set<number>();
  collectCoveredDayIndexes(effectiveGrantIntervals(grants, now), seen);
  return seen.size;
}

/**
 * 第 unlockDay 个有效授权自然日的日期（北京时间零点）。
 * 已解锁时返回实际解锁日；未解锁时返回按现有授权推演的预计解锁日；不可达返回 null。
 */
export function computeUnlockAt(
  grants: CourseAccessGrantLike[],
  unlockDay: number
): Date | null {
  const day = parseUnlockDay(unlockDay);
  const seen = new Set<number>();
  collectCoveredDayIndexes(
    effectiveGrantIntervals(grants, new Date(), { clipToNow: false }),
    seen
  );
  if (seen.size === 0) return null;
  const indexes = [...seen].sort((a, b) => a - b);
  if (day > indexes.length) return null;
  return startOfBeijingDay(indexes[day - 1]);
}

export function computeChapterUnlock(
  grants: CourseAccessGrantLike[],
  unlockDay: number,
  now = new Date()
): ChapterUnlock {
  const day = parseUnlockDay(unlockDay);
  const elapsedDays = countElapsedDays(grants, now);
  const unlockAt = computeUnlockAt(grants, day);
  return {
    elapsedDays,
    unlockState: day <= elapsedDays ? 'unlocked' : 'locked',
    unlockAt: unlockAt ? unlockAt.toISOString() : null,
  };
}
