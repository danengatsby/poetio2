import type { Metadata } from 'next';
import { getPoemDb } from '@/db/binding';
import type { VideoWithCommentCount } from '@/lib/video-types';
import { getMediaValidator } from '@/db/media-binding';
import type { MediaFile } from '@/db/media-validation';
import { listVideos } from '@/db/videos';
import { isOwnerEmail } from '@/lib/access';
import { pageMetadata } from '@/lib/content-metadata';
import { requestLanguage } from '@/lib/request-language';
import { getAdminEmail } from '../admin-auth';
import VideoGallery from './video-gallery';
import { pick } from '@/lib/site-language';
export const dynamic = 'force-dynamic';
export async function generateMetadata(): Promise<Metadata> {
  const language = await requestLanguage();
  return pageMetadata({
    title: pick(
      language,
      'Video — Poetio',
      'Video — Poetio',
      'Vidéos — Poetio',
      'Videos — Poetio',
      'Vídeos — Poetio',
      'Video — Poetio',
    ),
    description: pick(
      language,
      'Colecția video Poetio.',
      'The Poetio video collection.',
      'La collection vidéo Poetio.',
      'Die Videosammlung von Poetio.',
      'La colección de vídeos de Poetio.',
      'La collezione video di Poetio.',
    ),
    path: '/video',
    language,
  });
}
export default async function VideoPage() {
  const language = await requestLanguage();
  const canAdmin = isOwnerEmail(await getAdminEmail());
  let videos: VideoWithCommentCount[] = [];
  let failed = false;
  try {
    const db = getPoemDb();
    videos = await listVideos(db, false);
    const validator = getMediaValidator();
    if (validator?.cachedDuration && videos.length) {
      const files = await db
        .prepare(
          'SELECT id,object_key,content_hash,byte_size,content_type FROM video_files WHERE id IN (SELECT file_id FROM videos)',
        )
        .all<MediaFile>();
      const durations = new Map<string, number>();
      await Promise.all(
        files.results.map(async file => {
          const duration = await validator.cachedDuration?.(file).catch(() => undefined);
          if (duration) durations.set(file.id, duration);
        }),
      );
      videos = videos.map(video => ({ ...video, duration: durations.get(video.file_id) }));
    }
  } catch (error) {
    console.error('Video collection unavailable', error);
    failed = true;
  }
  return <VideoGallery videos={videos} initialLanguage={language} canAdmin={canAdmin} failed={failed} />;
}
