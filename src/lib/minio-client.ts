export type MinioUploadOptions = {
  uploadUrl: string;
  file: File;
  contentType: string;
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
};

function abortError() {
  return new DOMException('upload aborted', 'AbortError');
}

export function uploadFileToMinio(input: MinioUploadOptions): Promise<void> {
  if (input.signal?.aborted) return Promise.reject(abortError());

  return new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();
    let settled = false;

    const cleanup = () => {
      input.signal?.removeEventListener('abort', abort);
    };
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      cleanup();
      callback();
    };
    const abort = () => {
      request.abort();
    };

    request.open('PUT', input.uploadUrl);
    request.setRequestHeader('Content-Type', input.contentType);
    request.upload.onprogress = (event) => {
      if (!event.lengthComputable || event.total <= 0) return;
      input.onProgress?.(Math.round((event.loaded / event.total) * 100));
    };
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) {
        input.onProgress?.(100);
        finish(resolve);
        return;
      }
      finish(() =>
        reject(new Error(`MinIO 视频上传失败（${request.status}）`))
      );
    };
    request.onerror = () => {
      finish(() => reject(new Error('MinIO 视频上传网络失败')));
    };
    request.onabort = () => {
      finish(() => reject(abortError()));
    };
    input.signal?.addEventListener('abort', abort, { once: true });
    request.send(input.file);
  });
}
