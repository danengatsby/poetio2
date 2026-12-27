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
      'Poezie în imagini – colecția video | Poetio',
      'Poetry on film – video collection | Poetio',
      'Poésie en images – collection vidéo | Poetio',
      'Poesie in Bildern – Videosammlung | Poetio',
      'Poesía en imágenes – colección de vídeos | Poetio',
      'Poesia per immagini – raccolta video | Poetio',
    ),
    description: pick(
      language,
      'Urmărește videoclipuri despre iubire, copilărie, dor și speranță. Alege o temă, caută după titlu sau găsește filme cu subtitrare în română.',
      'Watch short films about love, childhood, longing and hope. Browse by theme, search by title or find videos with Romanian subtitles.',
      'Regardez des vidéos sur l’amour, l’enfance et l’espoir. Explorez les thèmes ou trouvez des films sous-titrés en roumain.',
      'Entdecken Sie Videos über Liebe, Kindheit, Sehnsucht und Hoffnung. Suchen Sie nach Themen oder nach Filmen mit rumänischen Untertiteln.',
      'Descubre vídeos sobre el amor, la infancia y la esperanza. Explora los temas o busca vídeos con subtítulos en rumano.',
      'Guarda i video sull’amore, l’infanzia e la speranza. Esplora i temi o cerca filmati con sottotitoli in romeno.',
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
