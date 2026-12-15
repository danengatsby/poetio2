'use client';

// Use document navigation for the shared VPS/Sites header.
import type { SiteLanguage } from '@/lib/poem-types';
import { pick, siteCopy, SITE_LANGUAGES, withSiteLanguage } from '@/lib/site-language';
import LanguageSelector from './language-selector';
import SiteLogo from './site-logo';
import { useReader } from './reader-account';
import { ShoppingCart, UserRound, CircleUserRound } from 'lucide-react';
import { cartCount, useCart } from '@/lib/cart';
import { ReaderOptions } from './reader-options';
import { useAdminVisibility } from './admin-visibility';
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
  shopBar = false,
}: {
  language: SiteLanguage;
  onLanguageChange: (language: SiteLanguage) => void;
  authorPage?: boolean;
  videoPage?: boolean;
  booksPage?: boolean;
  poemPage?: boolean;
  /** A page outside the four sections, such as the not-found page: no section is marked. */
  otherPage?: boolean;
  shopBar?: boolean;
}) {
  const count = cartCount(useCart());
  const canAdmin = useAdminVisibility();
  const { reader } = useReader();
  const account = reader
    ? pick(language, 'Contul meu', 'My account', 'Mon compte', 'Mein Konto', 'Mi cuenta', 'Il mio account')
    : pick(
        language,
        'Autentificare și înscriere',
        'Sign in or register',
        'Connexion ou inscription',
        'Anmelden oder registrieren',
        'Entrar o registrarse',
        'Accedi o registrati',
      );
  const accountUrl = withSiteLanguage('/cont', language);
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
        <SiteLogo />
      </a>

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
        {!shopBar && count > 0 && (
          <a
            className="nav-link header-cart"
            href={withSiteLanguage('/cos', language)}
            aria-label={
              pick(language, 'Coș', 'Cart', 'Panier', 'Warenkorb', 'Carrito', 'Carrello') + ' (' + count + ')'
            }
          >
            <ShoppingCart size={17} aria-hidden="true" />
            {count}
          </a>
        )}
      </nav>
      <LanguageSelector language={language} onChange={onLanguageChange} compact />
      {/* Phones get one compact menu in place of the six buttons; CSS hides it on wider screens. */}
      <label className="site-language-mobile">
        <span>{pick(language, 'Site', 'Site', 'Site', 'Website', 'Sitio', 'Sito')}</span>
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
      </label>
      <div className="header-account">
        <a href={accountUrl} className="reader-entry" aria-label={account} title={account}>
          {reader ? <CircleUserRound aria-hidden="true" size={22} /> : <UserRound aria-hidden="true" size={20} />}
          <span className="reader-entry-label">
            {pick(language, 'Cont', 'Account', 'Compte', 'Konto', 'Cuenta', 'Account')}
          </span>
        </a>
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
            <a href={accountUrl}>{account}</a>
            <ThemeToggle language={language} />
            {canAdmin && (
              <a className="admin-entry" href="/admin">
                {copy.administration}
              </a>
            )}
            {!booksPage && !videoPage && !authorPage && !otherPage && <ReaderOptions language={language} />}
            <a href={withSiteLanguage('/feed.xml', language)}>Poetio RSS</a>
          </div>
        </details>
      </div>
    </header>
  );
}
