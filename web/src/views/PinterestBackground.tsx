import { useEffect, useRef } from 'react';

const SOURCE = '/api/media/pinterest/8c27933fd5b78e208d4a386f5587835f.m3u8';
const POSTER = 'https://i.pinimg.com/videos/thumbnails/originals/8c/27/93/8c27933fd5b78e208d4a386f5587835f.0000000.jpg';

export default function PinterestBackground({ className }: { className: string }) {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = SOURCE;
      void video.play().catch(() => {});
      return;
    }
    let hls: import('hls.js').default | null = null;
    let disposed = false;
    void import('hls.js').then(({ default: Hls }) => {
      if (disposed || !Hls.isSupported()) return;
      hls = new Hls({ enableWorker: true, maxBufferLength: 8, maxMaxBufferLength: 15 });
      hls.loadSource(SOURCE);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => { void video.play().catch(() => {}); });
    }).catch(() => {});
    return () => { disposed = true; hls?.destroy(); };
  }, []);

  return (
    <video
      ref={ref}
      className={className}
      muted
      autoPlay
      loop
      playsInline
      preload="none"
      poster={POSTER}
      aria-hidden="true"
    />
  );
}
