'use client';
import TranslatedCollectionLink from './translated-collection-link';
import type { Poem, SiteLanguage } from '@/lib/poem-types';
import type { AudioField } from '@/lib/poem-audio';
import { poemRecording, poemVersion } from '@/lib/poem-languages';
import PoemAudioPlayer from './poem-audio-player';
import usePoemReadingPreferences from './use-poem-reading-preferences';
import './poem-reading.css';
import { useState } from 'react';
import { useInBrowser } from './use-quote';
import { SITE_LANGUAGES, pick } from '@/lib/site-language';

export type ReadablePoem = Pick<
  Poem,
  | 'title'
  | 'author'
  | 'theme'
  | 'content'
  | 'source_language'
  | 'translated_title'
  | 'translated_theme'
  | 'translated_content'
  | 'fr_title'
  | 'fr_theme'
  | 'fr_content'
  | 'de_title'
  | 'de_theme'
  | 'de_content'
  | 'es_title'
  | 'es_theme'
  | 'es_content'
  | 'it_title'
  | 'it_theme'
  | 'it_content'
  | AudioField
>;
export default function PoemReading({
  poem,
  language,
  poemId,
  audioSrc,
  parallel: chosen,
  onCompare,
  mediaStatus = false,
  children,
}: {
  poem: ReadablePoem;
  language: SiteLanguage;
  poemId?: string;
  parallel?: SiteLanguage;
  onCompare?: (language?: SiteLanguage) => void;
  audioSrc?: string;
  mediaStatus?: boolean;
  children?: React.ReactNode;
}) {
  const version = poemVersion(poem, language),
    text = version ?? poem;
  const actualLanguage = version ? language : poem.source_language;
  const recording = poemRecording(poem, actualLanguage);
  const [preview, setPreview] = useState<SiteLanguage>();
  const parallel = onCompare ? chosen : preview;
  const setParallel = onCompare ?? setPreview;
  const translations = SITE_LANGUAGES.filter(value => value !== actualLanguage && poemVersion(poem, value));
  const other = parallel && parallel !== actualLanguage ? poemVersion(poem, parallel) : null;
  const preferences = usePoemReadingPreferences();
  const interactive = useInBrowser();
  return (
    <article className="poem-reading" lang={language}>
      <p className="eyebrow" lang={actualLanguage}>
        {text.theme || pick(language, 'Poezie', 'Poetry', 'Poésie', 'Lyrik', 'Poesía', 'Poesia')}
      </p>
      <h1 lang={actualLanguage}>
        {text.title ||
          pick(language, 'Fără titlu', 'Untitled', 'Sans titre', 'Ohne Titel', 'Sin título', 'Senza titolo')}
      </h1>
      {poem.author && <p className="reader-author">{poem.author}</p>}
      {children}
      <PoemAudioPlayer
        key={audioSrc || recording.id}
        queueId={poemId}
        audioId={recording.id}
        src={audioSrc}
        title={text.title}
        language={language}
        recording={recording.language}
        showStatus={mediaStatus}
      />
      {!version && (
        <p className="original-language-note">
          {pick(
            language,
            'Traducerea nu este disponibilă; se afișează originalul.',
            'Translation unavailable; showing the original.',
            'Traduction indisponible\u00a0; voici l’original.',
            'Übersetzung nicht verfügbar; das Original wird angezeigt.',
            'Traducción no disponible; se muestra el original.',
            'Traduzione non disponibile; viene mostrato l’originale.',
          )}{' '}
          <TranslatedCollectionLink language={language} />
        </p>
      )}
      {!mediaStatus && translations.length > 0 && (
        <label className="parallel-button" id="parallel">
          {pick(
            language,
            'Lectură bilingvă',
            'Bilingual reading',
            'Lecture bilingue',
            'Zweisprachig lesen',
            'Lectura bilingüe',
            'Lettura bilingue',
          )}
          <select
            disabled={!interactive}
            value={parallel || ''}
            onChange={event => setParallel((event.target.value as SiteLanguage) || undefined)}
          >
            <option value="">—</option>
            {translations.map(code => (
              <option key={code} value={code}>
                {new Intl.DisplayNames([language], { type: 'language' }).of(code)}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className={other ? 'parallel-text' : ''}>
        <div
          className="poem-text-frame poem-reading-text"
          data-width={preferences.width}
          lang={actualLanguage}
          style={{ fontSize: `${preferences.textSize}rem`, lineHeight: preferences.spacing }}
        >
          <div
            className="reader-body saved-poem-text"
            style={{ fontSize: `${preferences.textSize}rem`, lineHeight: preferences.spacing }}
          >
            {text.content}
          </div>
        </div>
        {other && (
          <div
            className="poem-text-frame poem-reading-text"
            lang={parallel}
            style={{ fontSize: `${preferences.textSize}rem`, lineHeight: preferences.spacing }}
          >
            <div
              className="reader-body"
              style={{ fontSize: preferences.textSize + 'rem', lineHeight: preferences.spacing }}
            >
              <strong>{other.title}</strong>
              {'\n'}
              {other.content}
            </div>
          </div>
        )}
      </div>
    </article>
  );
}
