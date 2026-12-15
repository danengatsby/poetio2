import type { SiteLanguage } from './poem-types';

export const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
export const VIDEO_ACCEPT = '.mp4,.webm,video/mp4,video/webm';
export type Video = {
  id: string;
  title: string;
  author: string;
  description: string;
  content_language: SiteLanguage;
  audio_language: SiteLanguage;
  themes: string[];
  file_id: string;
  subtitle_text: string;
  subtitle_language: SiteLanguage;
  revision: number;
  created_at: number;
  updated_at: number;
};
export type VideoWithCommentCount = Video & { comment_count: number; has_subtitles: number; duration?: number };
export type VideoInput = Pick<
  Video,
  | 'title'
  | 'author'
  | 'description'
  | 'content_language'
  | 'audio_language'
  | 'themes'
  | 'file_id'
  | 'subtitle_text'
  | 'subtitle_language'
>;
export const pilotSubtitles = {
  // The video's own id stays the same when its file is replaced in the admin.
  videoId: '386cbe99-91e0-4325-abcd-0e42edf84c66',
  path: '/subtitrari/o-zi-incarcata-de-mister.ro.vtt',
} as const;

// A still frame generated on the server; see db/video-posters.ts.
export const videoPosterPath = (fileId: string) => `/api/video-posters/${fileId}`;
export function videoFileType(file: Pick<File, 'name'>): string | null {
  return (
    ({ mp4: 'video/mp4', webm: 'video/webm' } as Record<string, string>)[
      file.name.split('.').pop()?.toLowerCase() || ''
    ] || null
  );
}
