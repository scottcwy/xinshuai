import { and, eq, isNull } from 'drizzle-orm';

import { db } from '@/core/db';
import { envConfigs } from '@/config';
import {
  chapter,
  course,
  lesson,
  mediaAsset,
  portfolioCase,
} from '@/config/db/schema';
import { hasActiveCourseAccess } from '@/modules/course-access/service';
import { assertKeyBucketClass } from '@/modules/media/keys';
import { canReadMediaAsset } from '@/modules/media/management-service';
import { getSignedHlsManifest } from '@/modules/media/manifest';
import {
  createPlaybackTokenService,
  type PlaybackTokenClaims,
} from '@/modules/media/playback-token';

type PlaybackServiceError = Error & { code: string };

function playbackError(code: string, message: string): PlaybackServiceError {
  const error = new Error(message) as PlaybackServiceError;
  error.code = code;
  return error;
}

function tokenService() {
  try {
    return createPlaybackTokenService(envConfigs.media_playback_secret);
  } catch {
    throw playbackError('INTERNAL_ERROR', '播放授权服务未配置');
  }
}

function tokenResponse(token: string, expiresAt: number, manifestUrl: string) {
  return {
    playbackToken: token,
    manifestUrl,
    expiresAt: new Date(expiresAt).toISOString(),
  };
}

function assertPlayableAsset(asset: any) {
  if (
    !asset ||
    asset.kind !== 'video' ||
    asset.bucketClass !== 'private-business' ||
    asset.status !== 'ready' ||
    typeof asset.manifestKey !== 'string' ||
    !asset.manifestKey.trim()
  ) {
    throw playbackError('MEDIA_NOT_READY', '媒体尚未准备完成');
  }
  try {
    assertKeyBucketClass(asset.manifestKey, 'private-business');
  } catch {
    throw playbackError('MEDIA_NOT_READY', '媒体尚未准备完成');
  }
}

async function getLearnerContext(tx: any, lessonId: string) {
  const [context] = await tx
    .select({
      lessonId: lesson.id,
      courseId: course.id,
      accessPolicy: course.accessPolicy,
      isPublished: course.isPublished,
      videoAssetId: lesson.videoAssetId,
      manifestKey: mediaAsset.manifestKey,
      assetKind: mediaAsset.kind,
      assetBucketClass: mediaAsset.bucketClass,
      assetStatus: mediaAsset.status,
      assetDeletedAt: mediaAsset.deletedAt,
    })
    .from(lesson)
    .innerJoin(chapter, eq(chapter.id, lesson.chapterId))
    .innerJoin(course, eq(course.id, chapter.courseId))
    .leftJoin(mediaAsset, eq(mediaAsset.id, lesson.videoAssetId))
    .where(
      and(
        eq(lesson.id, lessonId),
        isNull(lesson.deletedAt),
        isNull(chapter.deletedAt),
        isNull(course.deletedAt)
      )
    )
    .limit(1);
  if (!context) throw playbackError('NOT_FOUND', '小节不存在');
  return context;
}

function contextAsset(context: any) {
  return {
    id: context.videoAssetId,
    kind: context.assetKind,
    bucketClass: context.assetBucketClass,
    status: context.assetStatus,
    manifestKey: context.manifestKey,
    deletedAt: context.assetDeletedAt,
  };
}

async function assertLearnerPlaybackAccess(
  tx: any,
  userId: string,
  context: any,
  now: Date
) {
  if (!context.isPublished) {
    throw playbackError('COURSE_NOT_PUBLISHED', '课程尚未发布');
  }
  if (context.accessPolicy === 'restricted') {
    if (!(await hasActiveCourseAccess(userId, context.courseId, now, tx))) {
      throw playbackError(
        'COURSE_ACCESS_REQUIRED',
        '受限课程需要有效课程访问资格'
      );
    }
  } else if (context.accessPolicy !== 'free') {
    throw playbackError('COURSE_ACCESS_POLICY_INVALID', '课程访问策略无效');
  }
  const asset = contextAsset(context);
  assertPlayableAsset(asset);
  return asset;
}

export async function issueLearnerPlaybackToken(
  userId: string,
  lessonId: string
) {
  return db().transaction(async (tx: any) => {
    const context = await getLearnerContext(tx, lessonId);
    const asset = await assertLearnerPlaybackAccess(
      tx,
      userId,
      context,
      new Date()
    );
    const service = tokenService();
    const token = service.signMePlaybackToken({
      userId,
      lessonId,
      assetId: asset.id,
    });
    const claims = service.verifyPlaybackToken(token);
    return tokenResponse(
      token,
      claims.expiresAt,
      `/api/me/playback/${token}/manifest.m3u8`
    );
  });
}

async function getReadyVideoAsset(tx: any, assetId: string) {
  const [asset] = await tx
    .select()
    .from(mediaAsset)
    .where(
      and(
        eq(mediaAsset.id, assetId),
        eq(mediaAsset.kind, 'video'),
        eq(mediaAsset.bucketClass, 'private-business'),
        isNull(mediaAsset.deletedAt)
      )
    )
    .limit(1);
  if (!asset) throw playbackError('NOT_FOUND', '媒体资产不存在');
  assertPlayableAsset(asset);
  return asset;
}

export async function issueAdminPlaybackToken(userId: string, assetId: string) {
  return db().transaction(async (tx: any) => {
    const asset = await getReadyVideoAsset(tx, assetId);
    if (!(await canReadMediaAsset(tx, userId, asset, new Date()))) {
      throw playbackError('NOT_FOUND', '媒体资产不存在');
    }
    const service = tokenService();
    const token = service.signAdminPlaybackToken({ userId, assetId });
    const claims = service.verifyPlaybackToken(token);
    return tokenResponse(
      token,
      claims.expiresAt,
      `/api/admin/media-playback/${token}/manifest.m3u8`
    );
  });
}

export async function issuePublicPortfolioPlaybackToken(caseId: string) {
  return db().transaction(async (tx: any) => {
    const [row] = await tx
      .select({
        caseId: portfolioCase.id,
        assetId: portfolioCase.videoAssetId,
        isActive: portfolioCase.isActive,
        deletedAt: portfolioCase.deletedAt,
        asset: mediaAsset,
      })
      .from(portfolioCase)
      .leftJoin(mediaAsset, eq(mediaAsset.id, portfolioCase.videoAssetId))
      .where(eq(portfolioCase.id, caseId))
      .limit(1);
    if (!row || !row.isActive || row.deletedAt) {
      throw playbackError('NOT_FOUND', '案例不存在');
    }
    assertPlayableAsset(row.asset);
    const service = tokenService();
    const token = service.signPublicPlaybackToken({
      caseId,
      assetId: row.assetId as string,
    });
    const claims = service.verifyPlaybackToken(token);
    return tokenResponse(
      token,
      claims.expiresAt,
      `/api/public/portfolio-playback/${token}/manifest.m3u8`
    );
  });
}

function verifyToken(token: string) {
  try {
    return tokenService().verifyPlaybackToken(token);
  } catch (error) {
    if ((error as { code?: string })?.code === 'PLAYBACK_TOKEN_INVALID') {
      throw error;
    }
    throw playbackError('PLAYBACK_TOKEN_INVALID', '播放授权无效');
  }
}

async function manifestForAsset(assetId: string, manifestKey: string) {
  return getSignedHlsManifest({ assetId, manifestKey });
}

export async function getLearnerPlaybackManifest(
  userId: string,
  token: string
) {
  const claims = verifyToken(token);
  if (claims.scope !== 'me' || claims.userId !== userId) {
    throw playbackError('PLAYBACK_TOKEN_INVALID', '播放授权无效');
  }
  return db().transaction(async (tx: any) => {
    const context = await getLearnerContext(tx, claims.lessonId);
    const asset = await assertLearnerPlaybackAccess(
      tx,
      userId,
      context,
      new Date()
    );
    if (asset.id !== claims.assetId) {
      throw playbackError('PLAYBACK_TOKEN_INVALID', '播放授权无效');
    }
    return manifestForAsset(asset.id, asset.manifestKey);
  });
}

export async function getAdminPlaybackManifest(userId: string, token: string) {
  const claims = verifyToken(token);
  if (claims.scope !== 'admin' || claims.userId !== userId) {
    throw playbackError('PLAYBACK_TOKEN_INVALID', '播放授权无效');
  }
  return db().transaction(async (tx: any) => {
    const asset = await getReadyVideoAsset(tx, claims.assetId);
    if (!(await canReadMediaAsset(tx, userId, asset, new Date()))) {
      throw playbackError('NOT_FOUND', '媒体资产不存在');
    }
    return manifestForAsset(asset.id, asset.manifestKey);
  });
}

export async function getPublicPortfolioPlaybackManifest(token: string) {
  const claims = verifyToken(token);
  if (claims.scope !== 'public') {
    throw playbackError('PLAYBACK_TOKEN_INVALID', '播放授权无效');
  }
  return db().transaction(async (tx: any) => {
    const [row] = await tx
      .select({
        caseId: portfolioCase.id,
        isActive: portfolioCase.isActive,
        deletedAt: portfolioCase.deletedAt,
        asset: mediaAsset,
      })
      .from(portfolioCase)
      .leftJoin(mediaAsset, eq(mediaAsset.id, portfolioCase.videoAssetId))
      .where(eq(portfolioCase.id, claims.caseId))
      .limit(1);
    if (!row || !row.isActive || row.deletedAt) {
      throw playbackError('NOT_FOUND', '案例不存在');
    }
    assertPlayableAsset(row.asset);
    if (row.asset.id !== claims.assetId) {
      throw playbackError('PLAYBACK_TOKEN_INVALID', '播放授权无效');
    }
    return manifestForAsset(row.asset.id, row.asset.manifestKey);
  });
}

export function playbackErrorResponse(error: unknown) {
  const typed = error as { code?: unknown; message?: unknown } | null;
  return {
    code: typeof typed?.code === 'string' ? typed.code : 'INTERNAL_ERROR',
    message:
      typeof typed?.message === 'string' ? typed.message : '服务器内部错误',
  };
}
