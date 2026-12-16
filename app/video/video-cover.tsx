'use client';
/* eslint-disable @next/next/no-img-element -- Private, revalidated poster endpoint without an image proxy. */

import { useEffect, useRef, useState } from 'react';
import { Play } from 'lucide-react';
import { videoPosterPath } from '@/lib/video-types';
import { poetioToneFor } from '@/lib/poetio-artwork';

export default function VideoCover({ fileId, title, theme }: { fileId: string; title: string; theme: string }) {
  const poster = videoPosterPath(fileId);
  const image = useRef<HTMLImageElement>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const element = image.current;
    if (!element?.complete) return;
    if (element.naturalWidth > 0) setReady(true);
    else setFailed(true);
  }, [poster]);

  return (
    <span
      className={`video-cover${ready ? ' video-cover-ready' : ''}${failed ? ' video-cover-fallback' : ''}`}
      data-tone={poetioToneFor(`${theme} ${title}`)}
      aria-hidden="true"
    >
      {ready && <img className="video-cover-backdrop" src={poster} alt="" />}
      <img
        ref={image}
        className="video-cover-frame"
        src={poster}
        alt=""
        loading="lazy"
        decoding="async"
        onLoad={() => {
          setFailed(false);
          setReady(true);
        }}
        onError={() => {
          setReady(false);
          setFailed(true);
        }}
      />
      <span className="video-cover-art">
        <span className="video-cover-copy">
          <span className="video-cover-brand">
            Poetio<span>✳</span>
          </span>
          {theme && <span className="video-cover-theme">{theme}</span>}
          <strong>{title}</strong>
        </span>
      </span>
      {ready && <span className="video-cover-watermark">Poetio ✳</span>}
      <span className="video-play">
        <Play size={26} fill="currentColor" />
      </span>
    </span>
  );
}
