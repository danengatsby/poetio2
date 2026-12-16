import type { SiteLanguage } from '@/lib/poem-types';
import type { Video } from '@/lib/video-types';
import { languageName, videoLanguageSummary } from '@/lib/video-metadata';
import { pick } from '@/lib/site-language';

export default function VideoLanguageBadges({
  video,
  language,
  hasSubtitles,
}: {
  video: Pick<Video, 'content_language' | 'audio_language' | 'subtitle_language'>;
  language: SiteLanguage;
  hasSubtitles: boolean;
}) {
  return (
    <span className="video-language-meta" aria-label={videoLanguageSummary(video, language, hasSubtitles)}>
      <span>
        {pick(language, 'Original', 'Original', 'Original', 'Original', 'Original', 'Originale')} ·{' '}
        {languageName(video.content_language, language)}
      </span>
      <span>
        {pick(language, 'Audio', 'Audio', 'Audio', 'Audio', 'Audio', 'Audio')} ·{' '}
        {languageName(video.audio_language, language)}
      </span>
      {hasSubtitles && <span>CC · {languageName(video.subtitle_language, language)}</span>}
    </span>
  );
}
