import { createHash } from 'node:crypto';
import { mkdir, open, rm, type FileHandle } from 'node:fs/promises';
import { join } from 'node:path';

import { getUuid } from '@/lib/hash';

type MultipartError = Error & { code: string };

function multipartError(code: string, message: string): MultipartError {
  const error = new Error(message) as MultipartError;
  error.code = code;
  return error;
}

function isPermissionError(error: unknown) {
  const code = (error as { code?: unknown } | null)?.code;
  return code === 'EACCES' || code === 'EPERM';
}

function getBoundary(contentType: string) {
  const match = contentType.match(/(?:^|;)\s*boundary=(?:"([^"]+)"|([^;]+))/i);
  const boundary = (match?.[1] || match?.[2] || '').trim();
  if (!boundary || /[\r\n]/.test(boundary)) {
    throw multipartError('MEDIA_UPLOAD_INVALID', 'multipart boundary 无效');
  }
  return boundary;
}

function parseHeaders(raw: Buffer) {
  const headers = new Map<string, string>();
  for (const line of raw.toString('latin1').split('\r\n')) {
    const separator = line.indexOf(':');
    if (separator <= 0) continue;
    headers.set(
      line.slice(0, separator).trim().toLowerCase(),
      line.slice(separator + 1).trim()
    );
  }
  return headers;
}

export function decodeMultipartFilename(raw: string): string {
  if ([...raw].some((char) => char.codePointAt(0)! > 0xff)) return raw;
  const bytes = Buffer.from(raw, 'latin1');
  let decoded: string;
  try {
    decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return raw;
  }
  return decoded === raw ? raw : decoded;
}

function parseContentDisposition(value: string) {
  const name = value.match(/(?:^|;)\s*name="([^"]*)"/i)?.[1];
  const filename = value.match(/(?:^|;)\s*filename="([^"]*)"/i)?.[1];
  if (!name)
    throw multipartError('MEDIA_UPLOAD_INVALID', 'multipart 字段名缺失');
  return {
    name,
    filename: filename
      ? decodeMultipartFilename(
          filename
            .replace(/^.*[\\/]/, '')
            .replace(/[\r\n]/g, '')
            .slice(0, 255)
        )
      : null,
  };
}

export type MultipartUpload = {
  fields: Record<string, string>;
  file: {
    filename: string;
    mimeType: string;
    tempPath: string;
    sizeBytes: number;
    sha256: string;
  };
};

export type MultipartBeforeFileInput = {
  fields: Readonly<Record<string, string>>;
  filename: string;
  mimeType: string;
};

export async function parseMultipartUpload(
  request: Request,
  input: {
    tempDir: string;
    maxFileBytes: number;
    fileField?: string;
    maxFieldBytes?: number;
    maxFields?: number;
    maxParts?: number;
    maxTotalBytes?: number;
    beforeFile?: (input: MultipartBeforeFileInput) => Promise<void> | void;
  }
): Promise<MultipartUpload> {
  const body = request.body;
  if (!body) throw multipartError('MEDIA_UPLOAD_INVALID', '上传请求没有文件流');
  const contentType = request.headers.get('content-type') || '';
  if (!/^multipart\/form-data\s*;/i.test(contentType)) {
    throw multipartError(
      'MEDIA_UPLOAD_INVALID',
      '请求必须使用 multipart/form-data'
    );
  }
  const boundary = getBoundary(contentType);
  const initialBoundary = Buffer.from(`--${boundary}\r\n`);
  const bodyBoundary = Buffer.from(`\r\n--${boundary}`);
  const crlf = Buffer.from('\r\n');
  const closingBoundary = Buffer.from('--');
  const maxFieldBytes = input.maxFieldBytes ?? 64 * 1024;
  const maxFields = input.maxFields ?? 16;
  const maxParts = input.maxParts ?? maxFields + 1;
  const maxTotalBytes =
    input.maxTotalBytes ??
    input.maxFileBytes + maxFields * maxFieldBytes + 256 * 1024;
  const fileField = input.fileField ?? 'file';

  try {
    await mkdir(input.tempDir, { recursive: true });
  } catch (error) {
    if (isPermissionError(error)) {
      throw multipartError(
        'MEDIA_TEMP_STORAGE_UNAVAILABLE',
        '媒体临时目录不可写'
      );
    }
    throw error;
  }
  const tempPath = join(input.tempDir, `upload-${getUuid()}.tmp`);
  const reader = body.getReader();
  let buffer = Buffer.alloc(0);
  let ended = false;
  let receivedBytes = 0;

  const pull = async () => {
    if (ended)
      throw multipartError('MEDIA_UPLOAD_INVALID', 'multipart 数据不完整');
    const next = await reader.read();
    if (next.done) {
      ended = true;
      throw multipartError('MEDIA_UPLOAD_INVALID', 'multipart 数据不完整');
    }
    if (next.value.byteLength) {
      receivedBytes += next.value.byteLength;
      if (receivedBytes > maxTotalBytes) {
        throw multipartError('MEDIA_SIZE_LIMIT', '上传请求超过总大小限制');
      }
      buffer = Buffer.concat([buffer, Buffer.from(next.value)]);
    }
  };

  const readUntil = async (marker: Buffer, limit: number) => {
    while (true) {
      const index = buffer.indexOf(marker);
      if (index >= 0) {
        const value = buffer.subarray(0, index);
        buffer = buffer.subarray(index + marker.length);
        return value;
      }
      if (buffer.length > limit + marker.length) {
        throw multipartError('MEDIA_UPLOAD_INVALID', 'multipart 字段过大');
      }
      await pull();
    }
  };

  const consumeBody = async (
    fileHandle: FileHandle | null,
    hash: ReturnType<typeof createHash> | null
  ) => {
    let totalBytes = 0;
    const fieldChunks: Buffer[] = [];

    const writePartChunk = async (chunk: Buffer) => {
      if (!chunk.length) return;
      totalBytes += chunk.length;
      if (fileHandle) {
        if (totalBytes > input.maxFileBytes) {
          throw multipartError('MEDIA_SIZE_LIMIT', '上传文件超过大小限制');
        }
        hash?.update(chunk);
        await fileHandle.write(chunk);
        return;
      }
      if (totalBytes > maxFieldBytes) {
        throw multipartError('MEDIA_UPLOAD_INVALID', 'multipart 字段过大');
      }
      fieldChunks.push(chunk);
    };

    while (true) {
      const index = buffer.indexOf(bodyBoundary);
      if (index >= 0) {
        if (buffer.length < index + bodyBoundary.length + 2) {
          await pull();
          continue;
        }

        const suffix = buffer.subarray(
          index + bodyBoundary.length,
          index + bodyBoundary.length + 2
        );
        if (!suffix.equals(crlf) && !suffix.equals(closingBoundary)) {
          await writePartChunk(buffer.subarray(0, index + bodyBoundary.length));
          buffer = buffer.subarray(index + bodyBoundary.length);
          continue;
        }

        await writePartChunk(buffer.subarray(0, index));
        buffer = buffer.subarray(index + bodyBoundary.length);
        return { sizeBytes: totalBytes, value: Buffer.concat(fieldChunks) };
      }

      const safeLength = Math.max(0, buffer.length - bodyBoundary.length + 1);
      if (safeLength > 0) {
        await writePartChunk(buffer.subarray(0, safeLength));
        buffer = buffer.subarray(safeLength);
      } else {
        await pull();
      }
    }
  };

  const fields: Record<string, string> = {};
  let file: MultipartUpload['file'] | null = null;
  let fileHandle: FileHandle | null = null;
  let fileHash: ReturnType<typeof createHash> | null = null;
  let fieldCount = 0;
  let partCount = 0;

  try {
    while (buffer.length < initialBoundary.length) await pull();
    if (!buffer.subarray(0, initialBoundary.length).equals(initialBoundary)) {
      throw multipartError('MEDIA_UPLOAD_INVALID', 'multipart 起始边界无效');
    }
    buffer = buffer.subarray(initialBoundary.length);

    while (true) {
      partCount += 1;
      if (partCount > maxParts) {
        throw multipartError('MEDIA_UPLOAD_INVALID', 'multipart part 数量过多');
      }
      const headers = parseHeaders(
        await readUntil(Buffer.from('\r\n\r\n'), maxFieldBytes)
      );
      const disposition = parseContentDisposition(
        headers.get('content-disposition') || ''
      );
      const isFile =
        disposition.name === fileField && disposition.filename !== null;

      if (isFile) {
        if (file)
          throw multipartError('MEDIA_UPLOAD_INVALID', '只允许一个文件字段');
        await input.beforeFile?.({
          fields,
          filename: disposition.filename || 'upload.bin',
          mimeType:
            headers.get('content-type')?.toLowerCase() ||
            'application/octet-stream',
        });
        try {
          fileHandle = await open(tempPath, 'w');
        } catch (error) {
          if (isPermissionError(error)) {
            throw multipartError(
              'MEDIA_TEMP_STORAGE_UNAVAILABLE',
              '媒体临时目录不可写'
            );
          }
          throw error;
        }
        fileHash = createHash('sha256');
        const result = await consumeBody(fileHandle, fileHash);
        await fileHandle.close();
        fileHandle = null;
        file = {
          filename: disposition.filename || 'upload.bin',
          mimeType:
            headers.get('content-type')?.toLowerCase() ||
            'application/octet-stream',
          tempPath,
          sizeBytes: result.sizeBytes,
          sha256: fileHash.digest('hex'),
        };
        fileHash = null;
      } else {
        fieldCount += 1;
        if (fieldCount > maxFields) {
          throw multipartError(
            'MEDIA_UPLOAD_INVALID',
            'multipart 字段数量过多'
          );
        }
        const result = await consumeBody(null, null);
        fields[disposition.name] = result.value.toString('utf8');
      }

      if (buffer.length < 2) await pull();
      if (buffer.subarray(0, 2).equals(closingBoundary)) {
        buffer = buffer.subarray(2);
        if (buffer.length < 2 && !ended) await pull();
        if (buffer.subarray(0, 2).equals(crlf)) buffer = buffer.subarray(2);
        break;
      }
      if (buffer.subarray(0, 2).equals(crlf)) {
        buffer = buffer.subarray(2);
        continue;
      }
      throw multipartError('MEDIA_UPLOAD_INVALID', 'multipart 结束边界无效');
    }

    if (!file) throw multipartError('MEDIA_UPLOAD_INVALID', '缺少 file 字段');
    return { fields, file };
  } catch (error) {
    if (fileHandle) await fileHandle.close().catch(() => {});
    await rm(tempPath, { force: true });
    throw error;
  } finally {
    reader.releaseLock();
  }
}
