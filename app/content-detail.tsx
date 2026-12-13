'use client';
// Document navigation also updates localized metadata.
import type { Poem, SiteLanguage } from '@/lib/poem-types';
import { videoPosterPath, type Video } from '@/lib/video-types';
import { collectionReturnHref, type PoemCard } from '@/lib/poem-collection';
import { contentPath, poemHref } from '@/lib/content-metadata';
import { poemPath } from '@/lib/poem-path';
import { pick, rememberSiteLanguage, withSiteLanguage } from '@/lib/site-language';
import SiteHeader from './site-header';
import LanguageSelector from './language-selector';
import ReadingTools from './reading-tools';
import { poemVersion } from '@/lib/poem-languages';
import PoemReading from './poem-reading';
import { ReaderComments } from './poem-comments';
import VideoReading from './video/video-reading';
import { useState } from 'react';
import './video/video.css';
import './content-detail.css';
import LegalLinks from './legal-links';

export default function ContentDetail({
  poem,
  video,
  relatedBook,
  language,
  backHref,
  recommendation,
}: {
  poem?: Poem;
  video?: Video;
  relatedBook?: { id: string; title: string; page: number };
  language: SiteLanguage;
  backHref?: string;
  recommendation?: Pick<PoemCard, 'id' | 'path' | 'title' | 'language' | 'theme'> | null;
}) {
  const [copied, setCopied] = useState(false);
  const [manualLink, setManualLink] = useState('');
  const item = poem ?? video!;
  const path = poem ? poemPath(poem) : contentPath('video', item.id);
  const collectionPath = poem
    ? (backHref ?? withSiteLanguage('/#collection', language))
    : withSiteLanguage('/video', language);
  function changeLanguage(locale: SiteLanguage, fromPoem = false) {
    rememberSiteLanguage(locale);
    const query = new URLSearchParams({ lang: locale });
    if (poem && backHref) query.set('returnTo', collectionReturnHref(backHref, locale));
    window.location.assign(path + '?' + query.toString() + (fromPoem ? '#poem-language' : ''));
  }
  async function copy() {
    const link = new URL(withSiteLanguage(path, language), window.location.origin).href;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setManualLink('');
    } catch {
      setCopied(false);
      setManualLink(link);
    }
  }
  const share = (
    <div className="content-share">
      <button type="button" className="secondary-button" onClick={() => void copy()}>
        {pick(
          language,
          'Copiază linkul',
          'Copy link',
          'Copier le lien',
          'Link kopieren',
          'Copiar enlace',
          'Copia il link',
        )}
      </button>
      <span role="status">
        {copied
          ? pick(
              language,
              'Link copiat.',
              'Link copied.',
              'Lien copié.',
              'Link kopiert.',
              'Enlace copiado.',
              'Link copiato.',
            )
          : ''}
      </span>
      {manualLink && (
        <label>
          {pick(
            language,
            'Copiază manual linkul',
            'Copy the link manually',
            'Copiez le lien manuellement',
            'Link manuell kopieren',
            'Copia el enlace manualmente',
            'Copia il link manualmente',
          )}
          <input readOnly type="url" value={manualLink} onFocus={event => event.currentTarget.select()} />
        </label>
      )}
    </div>
  );
  return (
    <>
      <a className="skip-link" href="#main">
        {pick(
          language,
          'Mergi la conținut',
          'Skip to content',
          'Aller au contenu',
          'Zum Inhalt springen',
          'Ir al contenido',
          'Vai al contenuto',
        )}
      </a>
      <SiteHeader language={language} onLanguageChange={changeLanguage} videoPage={!!video} poemPage={!!poem} />
      <main id="main" className="content-detail shell" lang={language}>
        <a className="content-back" href={collectionPath}>
          ←{' '}
          {pick(
            language,
            'Înapoi la colecție',
            'Back to collection',
            'Retour à la collection',
            'Zurück zur Sammlung',
            'Volver a la colección',
            'Torna alla collezione',
          )}
        </a>
        {poem ? (
          <>
            <LanguageSelector language={language} onChange={value => changeLanguage(value, true)} compact forPoem />
            <PoemReading poem={poem} language={language}>
              {share}
              <ReadingTools
                language={language}
                share={false}
                poem={{ ...poem, ...poemVersion(poem, language), path }}
              />
            </PoemReading>
          </>
        ) : (
          <VideoReading
            video={video!}
            src={`/api/video-files/${video!.file_id}`}
            poster={videoPosterPath(video!.file_id)}
            language={language}
          >
            {share}
          </VideoReading>
        )}
        {relatedBook && (
          <a
            className="content-page-link"
            href={withSiteLanguage('/carti/' + relatedBook.id + '?pagina=' + relatedBook.page + '#lectura', language)}
          >
            {pick(
              language,
              'Citește în volum',
              'Read in the book',
              'Lire dans le livre',
              'Im Buch lesen',
              'Leer en el libro',
              'Leggi nel libro',
            )}{' '}
            · {relatedBook.title} · p. {relatedBook.page} →
          </a>
        )}
        {recommendation && (
          <aside className="next-poem">
            <p>
              {recommendation.theme
                ? pick(
                    language,
                    'Mai citește din tema',
                    'More on the theme',
                    'À lire sur le thème',
                    'Mehr zum Thema',
                    'Más sobre el tema',
                    'Altre poesie sul tema',
                  )
                : pick(
                    language,
                    'Mai citește',
                    'Read next',
                    'À lire ensuite',
                    'Weiterlesen',
                    'Sigue leyendo',
                    'Continua a leggere',
                  )}
              {recommendation.theme && (
                <>
                  {' '}
                  «<span lang={recommendation.language}>{recommendation.theme}</span>»
                </>
              )}
            </p>
            <a lang={recommendation.language} href={poemHref(recommendation.path, language, collectionPath)}>
              {recommendation.title} →
            </a>
          </aside>
        )}
        <ReaderComments
          endpoint={`/api/${poem ? 'poems' : 'videos'}/${item.id}/comments`}
          language={language}
          intro={
            video
              ? pick(
                  language,
                  'Ce ți-a transmis acest video?',
                  'What did this video bring to mind?',
                  'Qu’est-ce que cette vidéo vous a évoqué\u00a0?',
                  'Woran hat Sie dieses Video erinnert?',
                  '¿Qué te ha evocado este vídeo?',
                  'Che cosa ti ha suscitato questo video?',
                )
              : undefined
          }
        />
      </main>
      <footer className="site-footer shell">
        <a href={withSiteLanguage('/', language)} className="wordmark">
          Poetio✳
        </a>
        <p>
          <a href={collectionPath}>
            {pick(
              language,
              'Înapoi la colecție',
              'Back to collection',
              'Retour à la collection',
              'Zurück zur Sammlung',
              'Volver a la colección',
              'Torna alla collezione',
            )}
          </a>{' '}
          · <LegalLinks language={language} />
        </p>
      </footer>
    </>
  );
}
