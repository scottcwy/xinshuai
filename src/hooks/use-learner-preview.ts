import { useUserPermissions } from '@/hooks/use-user-permissions';

/**
 * 管理员学生端只读预览：URL 携带 preview=1 且当前用户有管理权限（admin.access）。
 * 预览不模拟学员、不做学员投影、不查看学员记录；仅以本人资格展示只读学生端。
 */
export function isLearnerPreviewUrl(
  search = typeof window !== 'undefined' ? window.location.search : ''
) {
  return new URLSearchParams(search).get('preview') === '1';
}

export function useLearnerPreviewMode() {
  return isLearnerPreviewUrl();
}

export function useLearnerPreviewPermission() {
  const preview = useLearnerPreviewMode();
  const permissionsQuery = useUserPermissions(preview);
  return {
    preview,
    isAdminPreview: preview && permissionsQuery.data?.isAdmin === true,
    isPending: preview && permissionsQuery.isPending,
  };
}
