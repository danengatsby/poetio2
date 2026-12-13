'use client';

// Use document navigation consistently with the shared header.
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { SiteLanguage } from '@/lib/poem-types';
import { pick, rememberSiteLanguage, siteCopy, withSiteLanguage } from '@/lib/site-language';
import AboutPoetio from '../about-poetio';
import SiteHeader from '../site-header';
import { ReaderComments } from '../poem-comments';
import LegalLinks from '../legal-links';

export default function AuthorProfile({
  initialLanguage,
  choices,
}: {
  initialLanguage: SiteLanguage;
  choices: { path: string; title: string }[];
}) {
  const [language, setLanguage] = useState(initialLanguage);
  const router = useRouter();
  const copy = siteCopy[language];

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
          'Mergi la biografie',
          'Skip to biography',
          'Aller à la biographie',
          'Zur Biografie springen',
          'Ir a la biografía',
          'Vai alla biografia',
        )}
      </a>
      <SiteHeader language={language} onLanguageChange={changeLanguage} authorPage />
      <main id="main" lang={language}>
        <section className="intro shell" aria-labelledby="page-title">
          <p className="eyebrow">{copy.author}</p>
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
          <div className="author-links">
            <a href={withSiteLanguage('/#collection', language)}>{copy.poems}</a>
            <a href={withSiteLanguage('/video', language)}>Video</a>
            <a href={withSiteLanguage('/carti', language)}>
              {pick(language, 'Cărți', 'Books', 'Livres', 'Bücher', 'Libros', 'Libri')}
            </a>
          </div>
          {choices.length > 0 && (
            <div className="author-choices">
              {choices.map(item => (
                <a key={item.path} href={withSiteLanguage(item.path, language)}>
                  {item.title} →
                </a>
              ))}
            </div>
          )}
        </section>
        <AboutPoetio language={language} portrait={{ src: '/assets/dan-enache.jpg', width: 960, height: 960 }} />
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
