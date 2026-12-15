import { suggestions } from '@/db/related-reading';
import { bookForVideo } from '@/db/related-reading';
import { notFound } from 'next/navigation';
import { getPoemDb } from '@/db/binding';
import { getVideo, validateVideoId } from '@/db/videos';
import { hasVideoPosters } from '@/db/video-binding';
import { videoPosterPath } from '@/lib/video-types';
import { requestLanguage } from '@/lib/request-language';
import { languageName, videoLanguageSummary } from '@/lib/video-metadata';
import { contentMetadata, contentPath, excerpt, safeJsonLd, siteOrigin } from '@/lib/content-metadata';
import ContentDetail from '../../content-detail';
import { pick } from '@/lib/site-language';
export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ lang?: string }> };
// Link previews show the film's own still where this runtime can render one.
const previewImage = (fileId: string) => (hasVideoPosters() ? videoPosterPath(fileId) : '/assets/poetio-balloons.png');
async function read(props: Props) {
  const { id } = await props.params;
  try {
    validateVideoId(id);
  } catch {
    notFound();
  }
  const video = await getVideo(getPoemDb(), id);
  if (!video) notFound();
  return { video, language: await requestLanguage() };
}
export async function generateMetadata(props: Props) {
  const { video, language } = await read(props);
  const displayTitle =
    video.content_language === language
      ? video.title
      : `${video.title} (${languageName(video.content_language, language)})`;
  return contentMetadata({
    title: displayTitle,
    author: video.author,
    description: `${videoLanguageSummary(video, language, Boolean(video.subtitle_text))} · ${excerpt(
      video.description,
      `${video.title} — ${pick(language, 'Video din colecția Poetio.', 'Video from the Poetio collection.', 'Vidéo de la collection Poetio.', 'Video aus der Poetio-Sammlung.', 'Vídeo de la colección Poetio.', 'Video della collezione Poetio.')}`,
    )}`,
    // Title, description and recording are the original's in every site language, so the page keeps
    // one address (as a book does): ?lang= versions name it as canonical and list no hreflang versions,
    // and the sitemap lists it once (db/sitemap.ts).
    path: contentPath('video', video.id),
    image: previewImage(video.file_id),
    language,
    updated: video.updated_at,
    published: video.created_at,
    video: `/api/video-files/${video.file_id}`,
  });
}
export default async function VideoPage(props: Props) {
  const { video, language } = await read(props);
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: safeJsonLd({
            '@context': 'https://schema.org',
            '@type': 'VideoObject',
            name: video.title,
            description: excerpt(video.description, video.title),
            inLanguage: video.content_language,
            audioLanguage: video.audio_language,
            author: video.author ? { '@type': 'Person', name: video.author } : undefined,
            uploadDate: new Date(video.created_at).toISOString(),
            contentUrl: siteOrigin + `/api/video-files/${video.file_id}`,
            url: siteOrigin + contentPath('video', video.id),
            thumbnailUrl: siteOrigin + previewImage(video.file_id),
          }),
        }}
      />
      <ContentDetail
        recommendations={await suggestions(getPoemDb(), 'video', [video.id], language)}
        relatedBook={await bookForVideo(getPoemDb(), video.id, video.title)}
        video={video}
        language={language}
      />
    </>
  );
}
