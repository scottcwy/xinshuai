import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  computeChapterUnlock,
  computeUnlockAt,
  countElapsedDays,
  effectiveGrantIntervals,
  parseUnlockDay,
  type CourseAccessGrantLike,
} from './course-unlock';

function grant(
  startsAt: string,
  expiresAt: string,
  revokedAt: string | null = null
): CourseAccessGrantLike {
  return {
    startsAt: new Date(startsAt),
    expiresAt: new Date(expiresAt),
    revokedAt,
  };
}

// 北京时间 = UTC+8：北京 2026-08-04 00:00 = 2026-08-03T16:00:00.000Z
describe('受限课程自然日解锁', () => {
  it('parseUnlockDay 对缺失/非法输入默认 1，正整数原样保留', () => {
    assert.equal(parseUnlockDay(undefined), 1);
    assert.equal(parseUnlockDay(null), 1);
    assert.equal(parseUnlockDay(0), 1);
    assert.equal(parseUnlockDay(-3), 1);
    assert.equal(parseUnlockDay(3.5), 1);
    assert.equal(parseUnlockDay('3'), 1);
    assert.equal(parseUnlockDay(1), 1);
    assert.equal(parseUnlockDay(7), 7);
  });

  it('按北京时间自然日计日，而非 24 小时窗', () => {
    // 北京 8/4 02:00 → 8/4 10:00，仅 1 天
    assert.equal(
      countElapsedDays(
        [grant('2026-08-03T18:00:00.000Z', '2026-08-04T02:00:00.000Z')],
        new Date('2026-08-04T04:00:00.000Z')
      ),
      1
    );
    // 北京 8/4 00:00 → 8/5 00:00（半开区间），仅覆盖 8/4
    assert.equal(
      countElapsedDays(
        [grant('2026-08-03T16:00:00.000Z', '2026-08-04T16:00:00.000Z')],
        new Date('2026-08-04T20:00:00.000Z')
      ),
      1
    );
    // 北京 8/4 00:00 → 8/5 12:00，覆盖 8/4、8/5 两天
    assert.equal(
      countElapsedDays(
        [grant('2026-08-03T16:00:00.000Z', '2026-08-05T04:00:00.000Z')],
        new Date('2026-08-05T08:00:00.000Z')
      ),
      2
    );
  });

  it('重叠与相接区间合并去重', () => {
    const now = new Date('2026-08-11T04:00:00.000Z');
    const merged = effectiveGrantIntervals(
      [
        grant('2026-08-03T16:00:00.000Z', '2026-08-10T16:00:00.000Z'), // 8/4-8/10
        grant('2026-08-05T16:00:00.000Z', '2026-08-08T16:00:00.000Z'), // 8/6-8/8
      ],
      now
    );
    assert.equal(merged.length, 1);
    assert.equal(
      countElapsedDays(
        [
          grant('2026-08-03T16:00:00.000Z', '2026-08-10T16:00:00.000Z'),
          grant('2026-08-05T16:00:00.000Z', '2026-08-08T16:00:00.000Z'),
        ],
        now
      ),
      7
    );
    // 相接区间（8/4-8/5 与 8/5-8/6）合并后仍为 2 天
    assert.equal(
      countElapsedDays(
        [
          grant('2026-08-03T16:00:00.000Z', '2026-08-04T16:00:00.000Z'),
          grant('2026-08-04T16:00:00.000Z', '2026-08-05T16:00:00.000Z'),
        ],
        now
      ),
      2
    );
  });

  it('过期、撤销暂停计日，重购从暂停处继续', () => {
    const now = new Date('2026-08-16T04:00:00.000Z'); // 北京 8/16 12:00
    // 第一段 8/4-8/8（4 天），空窗 8/8-8/11，第二段 8/12-8/16（5 天，被 now 截断）
    const paused = [
      grant('2026-08-03T16:00:00.000Z', '2026-08-07T16:00:00.000Z'),
      grant('2026-08-11T16:00:00.000Z', '2026-08-17T16:00:00.000Z'),
    ];
    assert.equal(countElapsedDays(paused, now), 9);
    // 撤销：8/4 开始、8/7 10:00 撤销 → 8/4-8/7 共 4 天，之后不再累计
    assert.equal(
      countElapsedDays(
        [
          grant(
            '2026-08-03T16:00:00.000Z',
            '2026-08-19T16:00:00.000Z',
            '2026-08-07T02:00:00.000Z'
          ),
        ],
        new Date('2026-08-10T04:00:00.000Z')
      ),
      4
    );
    // 已过期且 now 之后无授权：不再计入
    assert.equal(
      countElapsedDays(
        [grant('2026-08-03T16:00:00.000Z', '2026-08-04T16:00:00.000Z')],
        new Date('2026-08-10T04:00:00.000Z')
      ),
      1
    );
  });

  it('预计解锁日为第 unlockDay 个有效自然日（北京时间零点）', () => {
    const grants = [
      grant('2026-08-03T16:00:00.000Z', '2026-08-05T16:00:00.000Z'), // 8/4、8/5
      grant('2026-08-08T16:00:00.000Z', '2026-08-11T16:00:00.000Z'), // 8/9、8/10、8/11
    ];
    assert.equal(
      computeUnlockAt(grants, 1)?.toISOString(),
      '2026-08-03T16:00:00.000Z' // 北京 8/4 00:00
    );
    assert.equal(
      computeUnlockAt(grants, 3)?.toISOString(),
      '2026-08-08T16:00:00.000Z' // 北京 8/9 00:00（跳过 8/6-8/8 空窗）
    );
    assert.equal(computeUnlockAt(grants, 6), null); // 全部有效日只有 5 天
  });

  it('computeChapterUnlock 输出解锁状态、已累计天数和解锁日期', () => {
    const grants = [
      grant('2026-08-03T16:00:00.000Z', '2026-08-06T16:00:00.000Z'),
    ];
    const now = new Date('2026-08-05T04:00:00.000Z'); // 北京 8/5 12:00
    const unlocked = computeChapterUnlock(grants, 2, now);
    assert.equal(unlocked.elapsedDays, 2);
    assert.equal(unlocked.unlockState, 'unlocked');
    assert.equal(unlocked.unlockAt, '2026-08-04T16:00:00.000Z'); // 北京 8/5 00:00

    const locked = computeChapterUnlock(grants, 3, now);
    assert.equal(locked.elapsedDays, 2);
    assert.equal(locked.unlockState, 'locked');
    assert.equal(locked.unlockAt, '2026-08-05T16:00:00.000Z'); // 北京 8/6 00:00
  });
});
