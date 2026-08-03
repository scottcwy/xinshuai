/**
 * Browser-side Tencent COS slice upload (frozen spec §10). The server issues
 * short-lived STS credentials bound to one object key; the permanent
 * SecretId/SecretKey never appear on the client.
 */
export type CosUploadCredentials = {
  tmpSecretId: string;
  tmpSecretKey: string;
  token: string;
};

export type CosSliceUploadOptions = {
  bucket: string;
  region: string;
  key: string;
  credentials: CosUploadCredentials;
  file: File;
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
};

export type CosSliceUploadResult = {
  location?: string;
  statusCode?: number;
};

export async function sliceUploadToCos(
  options: CosSliceUploadOptions
): Promise<CosSliceUploadResult> {
  const { default: COS } = await import('cos-js-sdk-v5');
  const cos = new COS({
    getAuthorization: ((
      _options: unknown,
      callback: (data: unknown) => void
    ) => {
      callback({
        TmpSecretId: options.credentials.tmpSecretId,
        TmpSecretKey: options.credentials.tmpSecretKey,
        SecurityToken: options.credentials.token,
        StartTime: Math.floor(Date.now() / 1000) - 60,
        ExpiredTime: Math.floor(Date.now() / 1000) + 7200,
      });
    }) as never,
  });

  return new Promise<CosSliceUploadResult>((resolve, reject) => {
    let taskId: string | undefined;
    cos.sliceUploadFile(
      {
        Bucket: options.bucket,
        Region: options.region,
        Key: options.key,
        Body: options.file,
        ChunkSize: 8 * 1024 * 1024,
        AsyncLimit: 3,
        onTaskReady: (id: string) => {
          taskId = id;
        },
        onProgress: (info: { percent?: number }) => {
          options.onProgress?.(Math.round((info.percent || 0) * 100));
        },
      },
      (error: any, data: CosSliceUploadResult) => {
        if (error) reject(error);
        else resolve(data);
      }
    );
    options.signal?.addEventListener(
      'abort',
      () => {
        if (taskId) {
          try {
            cos.cancelTask(taskId);
          } catch {
            // Task may already be finished; abort is best-effort.
          }
        }
        reject(new DOMException('upload aborted', 'AbortError'));
      },
      { once: true }
    );
  });
}
