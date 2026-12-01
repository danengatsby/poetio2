'use client';

// Use document navigation for the shared VPS/Sites header.
import type { SiteLanguage } from '@/lib/poem-types';
import { pick, siteCopy, SITE_LANGUAGES, withSiteLanguage } from '@/lib/site-language';
import LanguageSelector from './language-selector';
import ThemeToggle from './theme-toggle';
import { useEffect, useRef } from 'react';
import './site-header.css';

export default function SiteHeader({
  language,
  onLanguageChange,
  authorPage = false,
  videoPage = false,
  booksPage = false,
  poemPage = false,
  otherPage = false,
}: {
  language: SiteLanguage;
  onLanguageChange: (language: SiteLanguage) => void;
  authorPage?: boolean;
  videoPage?: boolean;
  booksPage?: boolean;
  poemPage?: boolean;
  /** A page outside the four sections, such as the not-found page: no section is marked. */
  otherPage?: boolean;
}) {
  const copy = siteCopy[language];
  const options = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (event: PointerEvent) => {
      if (event.target instanceof Node && !options.current?.contains(event.target))
        options.current?.removeAttribute('open');
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, []);
  return (
    <header className="site-header public-header shell" lang={language}>
      <a href={withSiteLanguage('/', language)} className="wordmark" aria-label={copy.home}>
        Poetio<span aria-hidden="true">✳</span>
      </a>
      <span className="header-note">{copy.note}</span>
      <nav className="header-nav" aria-label={copy.navigation}>
        <a
          className="nav-link"
          href={
            authorPage || videoPage || booksPage || poemPage || otherPage
              ? withSiteLanguage('/#collection', language)
              : '#collection'
          }
          aria-current={!authorPage && !videoPage && !booksPage && !otherPage ? 'page' : undefined}
        >
          {copy.poems}
        </a>
        <a
          className="nav-link"
          href={withSiteLanguage('/video', language)}
          aria-current={videoPage ? 'page' : undefined}
        >
          {pick(language, 'Video', 'Video', 'Vidéo', 'Video', 'Vídeo', 'Video')}
        </a>
        <a
          className="nav-link"
          href={withSiteLanguage('/carti', language)}
          aria-current={booksPage ? 'page' : undefined}
        >
          {pick(language, 'Cărți', 'Books', 'Livres', 'Bücher', 'Libros', 'Libri')}
        </a>
        <a
          className="nav-link"
          href={withSiteLanguage('/autor', language)}
          aria-current={authorPage ? 'page' : undefined}
        >
          {copy.author}
        </a>
      </nav>
      <LanguageSelector language={language} onChange={onLanguageChange} compact />
      {/* Phones get one compact menu in place of the six buttons; CSS hides it on wider screens. */}
      <select
        className="site-language-select"
        value={language}
        aria-label={pick(
          language,
          'Limba site-ului',
          'Site language',
          'Langue du site',
          'Sprache der Website',
          'Idioma del sitio',
          'Lingua del sito',
        )}
        onChange={event => {
          const value = event.currentTarget.value as SiteLanguage;
          if (SITE_LANGUAGES.includes(value)) onLanguageChange(value);
        }}
      >
        {SITE_LANGUAGES.map(code => (
          <option key={code} value={code} lang={code}>
            {code.slice(0, 2).toUpperCase()}
          </option>
        ))}
      </select>
      <details
        className="site-options"
        ref={options}
        onKeyDown={event => {
          if (event.key === 'Escape' && options.current?.open) {
            event.preventDefault();
            options.current.open = false;
            options.current.querySelector('summary')?.focus();
          }
        }}
      >
        <summary>{pick(language, 'Opțiuni', 'Options', 'Options', 'Optionen', 'Opciones', 'Opzioni')}</summary>
        <div className="site-options-panel">
          <ThemeToggle language={language} />
          <a className="admin-entry" href="/admin">
            {copy.administration}
          </a>
        </div>
      </details>
    </header>
  );
}
