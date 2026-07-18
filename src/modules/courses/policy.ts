export type ManagedCourseAccess = {
  hasPermission: boolean;
  isAdmin: boolean;
  isTeacher: boolean;
  isBound: boolean;
};

export function canAccessManagedCourse({
  hasPermission,
  isAdmin,
  isTeacher,
  isBound,
}: ManagedCourseAccess) {
  if (!hasPermission) return false;
  if (isAdmin) return true;
  return isTeacher && isBound;
}
