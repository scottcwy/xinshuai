import { access, constants } from 'node:fs/promises';

export async function isMediaTempDirectoryWritable(directory: string) {
  const normalized = directory.trim();
  if (!normalized) return false;

  try {
    await access(normalized, constants.W_OK | constants.X_OK);
    return true;
  } catch {
    return false;
  }
}
