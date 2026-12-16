'use client';

// Use document navigation consistently with the shared header.
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { SiteLanguage } from '@/lib/poem-types';
import { pick, rememberSiteLanguage, siteCopy, withSiteLanguage } from '@/lib/site-language';
import Image from 'next/image';
import type { CoverBook } from '@/app/carti/book-covers';
import BookCovers from '@/app/carti/book-covers';
import VideoCover from '@/app/video/video-cover';
import { poetioArtworkFor } from '@/lib/poetio-artwork';
import { videoThemeLabel } from '@/lib/video-metadata';
import AboutPoetio from '../about-poetio';
import SiteHeader from '../site-header';
import { ReaderComments } from '../poem-comments';
import LegalLinks from '../legal-links';

export default function AuthorProfile({
  initialLanguage,
  choices,
  featuredVideo,
  featuredBook,
  portrait,
}: {
  initialLanguage: SiteLanguage;
  choices: { path: string; title: string; theme?: string }[];
  featuredVideo?: { id: string; title: string; file_id: string; themes: string[]; content_language: SiteLanguage };
  featuredBook?: CoverBook;
  portrait: { src: string; width: number; height: number };
}) {
  const [language, setLanguage] = useState(initialLanguage);
  const router = useRouter();
  const copy = siteCopy[language];
  const worksTitle = pick(
    language,
    'Lucrări de descoperit',
    'Selected works',
    'Œuvres à découvrir',
    'Zum Entdecken',
    'Obras por descubrir',
    'Opere da scoprire',
  );
  const poemType = pick(language, 'Poem', 'Poem', 'Poème', 'Gedicht', 'Poema', 'Poesia');
  const videoType = pick(language, 'Video', 'Video', 'Vidéo', 'Video', 'Vídeo', 'Video');
  const bookType = pick(language, 'Carte', 'Book', 'Livre', 'Buch', 'Libro', 'Libro');
  const openLabel = pick(language, 'Deschide', 'Open', 'Ouvrir', 'Öffnen', 'Abrir', 'Apri');

  function changeLanguage(value: SiteLanguage) {
    setLanguage(value);
    rememberSiteLanguage(value);
    router.refresh();
  }

  return (
    <>
      <a className="skip-link" href="#main">
        {pick(
          language,
          'Mergi la conținutul principal',
          'Skip to main content',
          'Aller au contenu principal',
          'Zum Hauptinhalt springen',
          'Ir al contenido principal',
          'Vai al contenuto principale',
        )}
      </a>
      <SiteHeader language={language} onLanguageChange={changeLanguage} authorPage />
      <main id="main" lang={language}>
        <section className="author-hero shell" aria-labelledby="page-title">
          <div className="author-portrait-frame">
            <Image
              src={portrait.src}
              alt={pick(
                language,
                'Portretul lui Dan Enache',
                'Portrait of Dan Enache',
                'Portrait de Dan Enache',
                'Porträt von Dan Enache',
                'Retrato de Dan Enache',
                'Ritratto di Dan Enache',
              )}
              width={portrait.width}
              height={portrait.height}
              sizes="(max-width:760px) 100vw, 42vw"
              priority
              unoptimized
            />
            <span className="author-portrait-mark" aria-hidden="true">
              ✳
            </span>
          </div>
          <div className="author-hero-copy">
            <p className="eyebrow">{copy.author} · Poetio</p>
            <h1 id="page-title">Dan Enache</h1>
            <p className="author-intro">
              {pick(
                language,
                'Dan Enache scrie despre iubire, memorie și vis. Pe Poetio îi poți citi poemele, le poți asculta sau poți deschide un volum întreg.',
                'Dan Enache writes about love, memory and dreams. Read or listen to a poem, or open a whole book.',
                'Dan Enache écrit sur l’amour, la mémoire et le rêve. Lis ou écoute un poème, ou ouvre un livre.',
                'Dan Enache schreibt über Liebe, Erinnerung und Träume. Lies ein Gedicht, hör es dir an oder öffne ein Buch.',
                'Dan Enache escribe sobre el amor, la memoria y los sueños. Lee o escucha un poema o abre un libro.',
                'Dan Enache scrive di amore, memoria e sogni. Leggi o ascolta una poesia oppure apri un libro.',
              )}
            </p>
            <a className="author-hero-link" href="#author-work-title">
              {pick(
                language,
                'Descoperă lucrările',
                'Explore selected works',
                'Découvrir les œuvres',
                'Werke entdecken',
                'Explorar las obras',
                'Scopri le opere',
              )}{' '}
              <span aria-hidden="true">↓</span>
            </a>
          </div>
        </section>
        <section className="author-work-section shell" aria-labelledby="author-work-title">
          <h2 id="author-work-title">{worksTitle}</h2>
          <div className="author-work-grid">
            {choices.map(item => (
              <a className="author-work-card" key={item.path} href={withSiteLanguage(item.path, language)}>
                <span
                  className={`author-work-media tone-${poetioArtworkFor(`${item.theme || ''} ${item.title}`).tone}`}
                >
                  <Image
                    src={poetioArtworkFor(`${item.theme || ''} ${item.title}`).src}
                    alt=""
                    fill
                    sizes="(max-width:760px) 40vw, 27vw"
                    loading="lazy"
                  />
                  <span className="author-work-mark" aria-hidden="true">
                    ✳
                  </span>
                </span>
                <span className="author-work-kind">{poemType}</span>
                <strong>{item.title}</strong>
                <span className="author-work-open">{openLabel} ↗</span>
              </a>
            ))}
            <a
              className="author-work-card"
              href={withSiteLanguage(featuredVideo ? `/video/${featuredVideo.id}` : '/video', language)}
            >
              {featuredVideo ? (
                <span className="author-work-media">
                  <VideoCover
                    fileId={featuredVideo.file_id}
                    title={featuredVideo.title}
                    theme={featuredVideo.themes.map(theme => videoThemeLabel(theme, language)).join(' · ')}
                  />
                </span>
              ) : (
                <span className="author-work-media author-work-illustration tone-dusk" aria-hidden="true">
                  ✳
                </span>
              )}
              <span className="author-work-kind">{videoType}</span>
              <strong lang={featuredVideo?.content_language}>
                {featuredVideo?.title ||
                  pick(
                    language,
                    'Poezie în mișcare',
                    'Poetry in motion',
                    'La poésie en mouvement',
                    'Poesie in Bewegung',
                    'Poesía en movimiento',
                    'Poesia in movimento',
                  )}
              </strong>
              <span className="author-work-open">{openLabel} ↗</span>
            </a>
            <a
              className="author-work-card"
              href={withSiteLanguage(featuredBook ? `/carti/${featuredBook.id}` : '/carti', language)}
            >
              {featuredBook ? (
                <div className="author-work-media author-book-media">
                  <BookCovers book={featuredBook} language={language} compact saleLinks={false} />
                </div>
              ) : (
                <span className="author-work-media author-work-illustration tone-paper" aria-hidden="true">
                  Poetio✳
                </span>
              )}
              <span className="author-work-kind">{bookType}</span>
              <strong>
                {featuredBook?.title ||
                  pick(
                    language,
                    'Volume de citit fără grabă',
                    'Books to read slowly',
                    'Des livres à lire à votre rythme',
                    'Bücher zum Lesen in Ruhe',
                    'Libros para leer sin prisa',
                    'Libri da leggere con calma',
                  )}
              </strong>
              <span className="author-work-open">{openLabel} ↗</span>
            </a>
          </div>
        </section>
        <AboutPoetio language={language} />
        <div className="about-comments shell">
          <ReaderComments
            endpoint="/api/about/comments"
            language={language}
            intro={pick(
              language,
              'Lasă un gând despre Poetio și povestea autorului.',
              'Share a thought about Poetio and the author’s story.',
              'Partagez une pensée sur Poetio et l’histoire de l’auteur.',
              'Teilen Sie einen Gedanken zu Poetio und zur Geschichte des Autors.',
              'Comparte una idea sobre Poetio y la historia del autor.',
              'Condividi un pensiero su Poetio e sulla storia dell’autore.',
            )}
          />
        </div>
      </main>
      <footer className="site-footer shell">
        <a className="wordmark" href={withSiteLanguage('/', language)}>
          Poetio<span aria-hidden="true">✳</span>
        </a>
        <p>
          {copy.footer} · <LegalLinks language={language} />
        </p>
        <a className="back-top" href="#">
          {copy.back} <span aria-hidden="true">↑</span>
        </a>
      </footer>
    </>
  );
}
