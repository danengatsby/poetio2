'use client';

import type { SiteLanguage } from '@/lib/poem-types';
import { pick, rememberSiteLanguage, withSiteLanguage } from '@/lib/site-language';
import SiteHeader from './site-header';
import LegalLinks from './legal-links';

/** The page for an address that leads nowhere: the site's header, a short note and the ways back. */
export default function NotFoundView({ language }: { language: SiteLanguage }) {
  function changeLanguage(value: SiteLanguage) {
    rememberSiteLanguage(value);
    window.location.assign(withSiteLanguage(location.pathname + location.search, value));
  }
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
      <SiteHeader language={language} onLanguageChange={changeLanguage} otherPage />
      <main id="main" className="not-found shell" lang={language}>
        <p className="eyebrow">404</p>
        <h1>
          {pick(
            language,
            'Pagina nu există',
            'This page does not exist',
            'Cette page n’existe pas',
            'Diese Seite gibt es nicht',
            'Esta página no existe',
            'Questa pagina non esiste',
          )}
        </h1>
        <p>
          {pick(
            language,
            'Poate adresa are o greșeală sau pagina a fost mutată. Poemele te așteaptă în colecție.',
            'The address may have a typo, or the page has moved. The poems are waiting in the collection.',
            'L’adresse contient peut-être une erreur, ou la page a été déplacée. Les poèmes vous attendent dans la collection.',
            'Vielleicht enthält die Adresse einen Fehler, oder die Seite wurde verschoben. Die Gedichte warten in der Sammlung.',
            'Puede que la dirección tenga un error o que la página se haya movido. Los poemas te esperan en la colección.',
            'Forse l’indirizzo contiene un errore o la pagina è stata spostata. Le poesie ti aspettano nella collezione.',
          )}
        </p>
        <div className="not-found-links">
          <a className="primary-button" href={withSiteLanguage('/#collection', language)}>
            {pick(
              language,
              'Mergi la poeme',
              'Go to the poems',
              'Aller aux poèmes',
              'Zu den Gedichten',
              'Ir a los poemas',
              'Vai alle poesie',
            )}
          </a>
          <a className="secondary-button" href={withSiteLanguage('/carti', language)}>
            {pick(language, 'Cărți', 'Books', 'Livres', 'Bücher', 'Libros', 'Libri')}
          </a>
          <a className="secondary-button" href={withSiteLanguage('/video', language)}>
            {pick(language, 'Video', 'Video', 'Vidéo', 'Video', 'Vídeo', 'Video')}
          </a>
        </div>
      </main>
      <footer className="site-footer shell">
        <a className="wordmark" href={withSiteLanguage('/', language)}>
          Poetio<span aria-hidden="true">✳</span>
        </a>
        <p>
          <LegalLinks language={language} />
        </p>
      </footer>
    </>
  );
}
