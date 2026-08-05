import { and, eq, isNull } from 'drizzle-orm';

import { db } from '@/core/db';
import { envConfigs } from '@/config';
import { mediaAsset, portfolioCase } from '@/config/db/schema';
import {
  getCourseElapsedDays,
  hasActiveCourseAccess,
  isCourseChapterUnlocked,
} from '@/modules/course-access/service';
import { findPublishedLesson } from '@/modules/courses/lifecycle-service';
import { assertKeyBucketClass } from '@/modules/media/keys';
import {
  canReadMediaAsset,
  reconcileReadyVideoAsset,
} from '@/modules/media/management-service';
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
    asset.deletedAt ||
    asset.kind !== 'video' ||
    asset.bucketClass !== 'private-business' ||
    asset.status !== 'ready' ||
    typeof asset.sourceKey !== 'string' ||
    !asset.sourceKey.trim() ||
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

export async function assertAssetStorageReady(
  asset: any,
  reconcile: (asset: any) => Promise<any> = reconcileReadyVideoAsset
) {
  if (
    !asset ||
    asset.deletedAt ||
    asset.kind !== 'video' ||
    asset.bucketClass !== 'private-business'
  ) {
    throw playbackError('MEDIA_NOT_READY', '媒体尚未准备完成');
  }
  try {
    const reconciled = await reconcile(asset);
    assertPlayableAsset(reconciled);
    return reconciled;
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (code === 'MEDIA_STORAGE_UNAVAILABLE') {
      throw playbackError('MEDIA_STORAGE_UNAVAILABLE', '媒体对象暂时无法确认');
    }
    if (code === 'NOT_FOUND') throw playbackError('NOT_FOUND', '资源不存在');
    if (code === 'MEDIA_NOT_READY') throw error;
    throw error;
  }
}

export async function reconcileMissingPlaybackAsset(
  asset: any,
  reconcile: (asset: any) => Promise<any> = reconcileReadyVideoAsset
): Promise<never> {
  try {
    await reconcile(asset);
  } catch (error) {
    if ((error as { code?: string })?.code === 'NOT_FOUND') {
      throw playbackError('NOT_FOUND', '资源不存在');
    }
    throw error;
  }
  throw playbackError('MEDIA_NOT_READY', '媒体尚未准备完成');
}

async function getLearnerContext(tx: any, lessonId: string) {
  const publishedLesson = await findPublishedLesson(tx, lessonId);
  if (!publishedLesson.videoAssetId) {
    throw playbackError('MEDIA_NOT_READY', '媒体尚未准备完成');
  }
  const [asset] = await tx
    .select({
      videoAssetId: mediaAsset.id,
      sourceKey: mediaAsset.sourceKey,
      manifestKey: mediaAsset.manifestKey,
      assetKind: mediaAsset.kind,
      assetBucketClass: mediaAsset.bucketClass,
      assetStatus: mediaAsset.status,
      assetDeletedAt: mediaAsset.deletedAt,
    })
    .from(mediaAsset)
    .where(eq(mediaAsset.id, publishedLesson.videoAssetId))
    .limit(1);
  return {
    ...asset,
    lessonId: publishedLesson.id,
    courseId: publishedLesson.courseId,
    accessPolicy: publishedLesson.accessPolicy,
    chapterUnlockDay: publishedLesson.chapterUnlockDay,
    isPublished: true,
  };
}

function contextAsset(context: any) {
  return {
    id: context.videoAssetId,
    kind: context.assetKind,
    bucketClass: context.assetBucketClass,
    status: context.assetStatus,
    manifestKey: context.manifestKey,
    sourceKey: context.sourceKey,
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
    const elapsedDays = await getCourseElapsedDays(
      tx,
      userId,
      context.courseId,
      now
    );
    if (!isCourseChapterUnlocked(context.chapterUnlockDay, elapsedDays)) {
      throw playbackError('LESSON_LOCKED', '章节尚未解锁');
    }
  } else if (context.accessPolicy !== 'free') {
    throw playbackError('COURSE_ACCESS_POLICY_INVALID', '课程访问策略无效');
  }
  const asset = contextAsset(context);
  return asset;
}

export async function issueLearnerPlaybackToken(
  userId: string,
  lessonId: string
) {
  const asset = await db().transaction(async (tx: any) => {
    const context = await getLearnerContext(tx, lessonId);
    return assertLearnerPlaybackAccess(tx, userId, context, new Date());
  });
  const verifiedAsset = await assertAssetStorageReady(asset);
  const service = tokenService();
  const token = service.signMePlaybackToken({
    userId,
    lessonId,
    assetId: verifiedAsset.id,
  });
  const claims = service.verifyPlaybackToken(token);
  return tokenResponse(
    token,
    claims.expiresAt,
    `/api/me/playback/${token}/manifest.m3u8`
  );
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
  return asset;
}

export async function issueAdminPlaybackToken(userId: string, assetId: string) {
  const asset = await db().transaction(async (tx: any) => {
    const asset = await getReadyVideoAsset(tx, assetId);
    if (!(await canReadMediaAsset(tx, userId, asset, new Date()))) {
      throw playbackError('NOT_FOUND', '媒体资产不存在');
    }
    return asset;
  });
  await assertAssetStorageReady(asset);
  const service = tokenService();
  const token = service.signAdminPlaybackToken({ userId, assetId });
  const claims = service.verifyPlaybackToken(token);
  return tokenResponse(
    token,
    claims.expiresAt,
    `/api/admin/media-playback/${token}/manifest.m3u8`
  );
}

export async function issuePublicPortfolioPlaybackToken(caseId: string) {
  const asset = await db().transaction(async (tx: any) => {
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
    return row.asset;
  });
  const verifiedAsset = await assertAssetStorageReady(asset);
  const service = tokenService();
  const token = service.signPublicPlaybackToken({
    caseId,
    assetId: verifiedAsset.id,
  });
  const claims = service.verifyPlaybackToken(token);
  return tokenResponse(
    token,
    claims.expiresAt,
    `/api/public/portfolio-playback/${token}/manifest.m3u8`
  );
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

async function manifestForAsset(asset: any) {
  try {
    return await getSignedHlsManifest({
      assetId: asset.id,
      sourceKey: asset.sourceKey,
      manifestKey: asset.manifestKey,
    });
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (
      code === 'MEDIA_HLS_OBJECT_MISSING' ||
      code === 'MEDIA_HLS_SOURCE_KEY_INVALID' ||
      code === 'MEDIA_HLS_MANIFEST_KEY_INVALID' ||
      code === 'MEDIA_MANIFEST_INVALID' ||
      code === 'MEDIA_OBJECT_NOT_FOUND'
    ) {
      return reconcileMissingPlaybackAsset(asset);
    }
    if (code === 'MEDIA_STORAGE_UNAVAILABLE') {
      throw playbackError('MEDIA_STORAGE_UNAVAILABLE', '媒体对象暂时无法确认');
    }
    throw error;
  }
}

export async function getLearnerPlaybackManifest(
  userId: string,
  token: string
) {
  const claims = verifyToken(token);
  if (claims.scope !== 'me' || claims.userId !== userId) {
    throw playbackError('PLAYBACK_TOKEN_INVALID', '播放授权无效');
  }
  const asset = await db().transaction(async (tx: any) => {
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
    return asset;
  });
  return manifestForAsset(await assertAssetStorageReady(asset));
}

export async function getAdminPlaybackManifest(userId: string, token: string) {
  const claims = verifyToken(token);
  if (claims.scope !== 'admin' || claims.userId !== userId) {
    throw playbackError('PLAYBACK_TOKEN_INVALID', '播放授权无效');
  }
  const asset = await db().transaction(async (tx: any) => {
    const asset = await getReadyVideoAsset(tx, claims.assetId);
    if (!(await canReadMediaAsset(tx, userId, asset, new Date()))) {
      throw playbackError('NOT_FOUND', '媒体资产不存在');
    }
    return asset;
  });
  return manifestForAsset(await assertAssetStorageReady(asset));
}

export async function getPublicPortfolioPlaybackManifest(token: string) {
  const claims = verifyToken(token);
  if (claims.scope !== 'public') {
    throw playbackError('PLAYBACK_TOKEN_INVALID', '播放授权无效');
  }
  const asset = await db().transaction(async (tx: any) => {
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
    if (!row.asset || row.asset.id !== claims.assetId) {
      throw playbackError('PLAYBACK_TOKEN_INVALID', '播放授权无效');
    }
    return row.asset;
  });
  return manifestForAsset(await assertAssetStorageReady(asset));
}

export { playbackErrorResponse } from './playback-http';
