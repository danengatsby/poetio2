'use client';
// Document navigation also updates localized metadata.
import type { Poem, SiteLanguage } from '@/lib/poem-types';
import RelatedLinks from '@/app/related-links';
import type { Suggestion } from '@/db/related-reading';
import { videoPosterPath, type Video } from '@/lib/video-types';
import { collectionReturnHref, type PoemCard } from '@/lib/poem-collection';
import { contentPath, poemHref } from '@/lib/content-metadata';
import { poemPath } from '@/lib/poem-path';
import { SITE_LANGUAGES, pick, rememberSiteLanguage, withSiteLanguage } from '@/lib/site-language';
import SiteHeader from './site-header';
import LanguageSelector from './language-selector';
import ReadingTools from './reading-tools';
import { poemVersion } from '@/lib/poem-languages';
import PoemReading from './poem-reading';
import { ReaderComments } from './poem-comments';
import VideoReading from './video/video-reading';
import { trackReading } from './visit-tracker';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useCollectionMetadata } from './use-collection-metadata';
import { poemImage } from '@/lib/poem-images';
import './video/video.css';
import './content-detail.css';
import LegalLinks from './legal-links';

function watchFragment(update: () => void) {
  window.addEventListener('hashchange', update);
  return () => window.removeEventListener('hashchange', update);
}
const fragment = () => window.location.hash;
const serverFragment = () => '';

export default function ContentDetail({
  recommendations,
  poem,
  video,
  relatedBook,
  language,
  backHref,
  recommendation,
  initialParallel,
}: {
  recommendations?: Record<string, Suggestion[]>;
  poem?: Poem;
  video?: Video;
  relatedBook?: { id: string; title: string; page: number };
  language: SiteLanguage;
  backHref?: string;
  initialParallel?: SiteLanguage;
  recommendation?: Pick<PoemCard, 'id' | 'path' | 'title' | 'language' | 'theme'> | null;
}) {
  const [parallel, setParallel] = useState(initialParallel);
  function compare(value?: SiteLanguage) {
    setParallel(value);
    setCopied(false);
    setManualLink('');
    const url = new URL(location.href);
    url.searchParams.set('lang', language);
    if (value) url.searchParams.set('parallel', value);
    else url.searchParams.delete('parallel');
    history.replaceState(history.state, '', url);
  }
  const [copied, setCopied] = useState(false);
  const [manualLink, setManualLink] = useState('');
  const item = poem ?? video!;
  const path = poem ? poemPath(poem) : contentPath('video', item.id);
  const selected = useMemo(() => {
    if (!poem) return;
    const version = poemVersion(poem, language);
    return {
      ...(version ?? poem),
      path,
      author: poem.author,
      language: version ? language : poem.source_language,
      languages: SITE_LANGUAGES.filter(lang => poemVersion(poem, lang)),
    };
  }, [poem, language, path]);
  useCollectionMetadata(selected, language, poem ? poemImage(poem) + (poem.image_id ? '?w=1280' : '') : undefined);
  const hash = useSyncExternalStore(watchFragment, fragment, serverFragment);
  const position = new URLSearchParams(hash.slice(1));
  const returnTo = position.get('returnTo') || backHref;
  const focusLanguage = position.get('focus') === 'poem-language';
  useEffect(() => {
    if (focusLanguage) document.getElementById('poem-language')?.scrollIntoView();
  }, [focusLanguage]);
  const collectionPath = poem ? collectionReturnHref(returnTo, language) : withSiteLanguage('/video', language);
  function changeLanguage(locale: SiteLanguage, fromPoem = false) {
    rememberSiteLanguage(locale);
    const query = new URLSearchParams({ lang: locale });
    if (parallel) query.set('parallel', parallel === locale ? language : parallel);
    const position = new URLSearchParams();
    if (poem && returnTo) position.set('returnTo', collectionReturnHref(returnTo, locale));
    if (fromPoem) position.set('focus', 'poem-language');
    window.location.assign(path + '?' + query.toString() + (position.size ? '#' + position : ''));
  }
  async function copy() {
    const url = new URL(withSiteLanguage(path, language), window.location.origin);
    if (parallel) url.searchParams.set('parallel', parallel);
    const link = url.href;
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
            <PoemReading poemId={poem.id} parallel={parallel} onCompare={compare} poem={poem} language={language}>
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
            themes={video!.themes}
            language={language}
          >
            {share}
          </VideoReading>
        )}
        {relatedBook && (
          <a
            className="content-page-link"
            onClick={() => trackReading('book', relatedBook.id, language)}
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
            <a
              lang={recommendation.language}
              href={poemHref(recommendation.path, recommendation.language, collectionPath)}
            >
              {recommendation.title} →
            </a>
          </aside>
        )}
        <RelatedLinks items={recommendations?.[item.id]} language={language} skip={relatedBook?.id} />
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
