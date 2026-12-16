'use client';
import type { Video } from '@/lib/video-types';
import type { SiteLanguage } from '@/lib/poem-types';
import VideoPlayer from './video-player';
import { pick } from '@/lib/site-language';
import { videoThemeLabel } from '@/lib/video-metadata';
import VideoLanguageBadges from './video-language-badges';
export default function VideoReading({
  video,
  src,
  poster,
  language,
  themes = [],
  children,
  mediaStatus = false,
}: {
  video: Pick<
    Video,
    | 'title'
    | 'author'
    | 'description'
    | 'content_language'
    | 'audio_language'
    | 'id'
    | 'subtitle_text'
    | 'subtitle_language'
  >;
  src?: string;
  poster?: string;
  language: SiteLanguage;
  themes?: string[];
  children?: React.ReactNode;
  mediaStatus?: boolean;
}) {
  return (
    <article>
      <p className="eyebrow">{pick(language, 'Video', 'Video', 'Vidéo', 'Video', 'Vídeo', 'Video')}</p>
      <h1 lang={video.content_language}>
        {video.title ||
          pick(language, 'Fără titlu', 'Untitled', 'Sans titre', 'Ohne Titel', 'Sin título', 'Senza titolo')}
      </h1>
      {video.author && <p className="reader-author">{video.author}</p>}
      <VideoLanguageBadges video={video} language={language} hasSubtitles={Boolean(video.subtitle_text)} />
      {themes.length > 0 && (
        <p className="video-detail-themes">
          <strong>{pick(language, 'Teme', 'Themes', 'Thèmes', 'Themen', 'Temas', 'Temi')}:</strong>{' '}
          {themes.map(theme => videoThemeLabel(theme, language)).join(' · ')}
        </p>
      )}
      {children}
      {src ? (
        <VideoPlayer
          key={src}
          src={src}
          subtitleSrc={!mediaStatus && video.subtitle_text ? `/api/videos/${video.id}/subtitles` : undefined}
          subtitleLanguage={video.subtitle_language || 'ro'}
          previewText={mediaStatus ? video.subtitle_text : undefined}
          poster={poster}
          title={video.title}
          language={language}
          audioLanguage={video.audio_language}
          showStatus={mediaStatus}
        />
      ) : (
        <p role="status">
          {pick(
            language,
            'Alege un fișier video pentru a verifica redarea.',
            'Choose a video to check playback.',
            'Choisissez une vidéo pour vérifier la lecture.',
            'Wählen Sie ein Video, um die Wiedergabe zu prüfen.',
            'Elige un vídeo para comprobar la reproducción.',
            'Scegli un video per controllare la riproduzione.',
          )}
        </p>
      )}
      <p className="video-description" lang={video.content_language}>
        {video.description}
      </p>
    </article>
  );
}
