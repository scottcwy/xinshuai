import { useState } from 'react';
import { ImageOff, Play } from 'lucide-react';

import type { Media } from '@/content/staraigc/types';

export function MediaFrame({
  media,
  className = '',
}: {
  media: Media;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const showImage = media.kind === 'image' && media.src && !failed;
  return (
    <div
      className={`staraigc-media ${className}`}
      style={{ aspectRatio: `${media.width}/${media.height}` }}
    >
      {showImage ? (
        <img
          src={media.src}
          alt={media.alt}
          width={media.width}
          height={media.height}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
        />
      ) : (
        <div
          className="staraigc-media-fallback"
          role="img"
          aria-label={media.alt}
        >
          {media.kind === 'video' ? (
            <Play aria-hidden="true" />
          ) : (
            <ImageOff aria-hidden="true" />
          )}
          <span>
            {media.kind === 'video' ? '视频作品待发布' : '项目视觉待补充'}
          </span>
        </div>
      )}
    </div>
  );
}
