'use client';
// GET navigation keeps the reading selection in the URL.
import RelatedLinks from '@/app/related-links';
/* eslint-disable @next/next/no-img-element -- Native srcset selects the fingerprinted WebP assets. */
import { responsiveImage } from '@/lib/responsive-images';
import type { Suggestion } from '@/db/related-reading';
import { useEffect, useRef, useState } from 'react';
import {
  hasCollectionFilters,
  collectionHref,
  collectionPageHref,
  POEM_PAGE_SIZE,
  type PoemCollection,
} from '@/lib/poem-collection';
import type { SiteLanguage } from '@/lib/poem-types';
import { pick, rememberSiteLanguage, siteCopy, withSiteLanguage } from '@/lib/site-language';
import { poemRecording } from '@/lib/poem-languages';
import PoemAudioPlayer from './poem-audio-player';
import './poem-reading.css';
import usePoemReadingPreferences from './use-poem-reading-preferences';
import PoemComments from './poem-comments';
import CollectionMenu from './collection-menu';
import { FavoriteButton, Verses } from './reading-tools';
import { trackReading } from './visit-tracker';
import { collectionNeighbors } from '@/lib/collection-navigation';
import { playlists, resultCount, type Discovery } from '@/lib/discovery';
import { poetioArtworkFor } from '@/lib/poetio-artwork';
import { foldSearch } from '@/lib/search-normalization';
import SiteHeader from './site-header';
import LanguageSelector from './language-selector';
import { poemHref } from '@/lib/content-metadata';
import { useCollectionMetadata } from './use-collection-metadata';
import { namesPoem, poemRef } from '@/lib/poem-path';
import './collection.css';
import LegalLinks from './legal-links';

function continueQueue(id: string) {
  try {
    sessionStorage.setItem('poetio:queue', JSON.stringify({ id, at: Date.now() }));
  } catch {}
}

export default function Showcase({
  recommendations,
  collection,
  explore,
  canAdmin,
  initialPoem,
}: {
  recommendations?: Record<string, Suggestion[]>;
  collection: PoemCollection;
  explore: Discovery;
  canAdmin: boolean;
  initialPoem?: string;
}) {
  const { poems, filters, page, pages, total } = collection;
  const language = filters.language,
    copy = siteCopy[language];
  const filtered = hasCollectionFilters(filters);
  const reset = collectionHref({
    ...filters,
    playlist: undefined,
    q: '',
    theme: '',
    topic: '',
    translation: 'all',
    sourceLanguage: 'all',
    audioOnly: false,
  });
  const discoveryFilters = {
    ...filters,
    playlist: undefined,
    q: '',
    theme: '',
    topic: '',
    translation: 'all' as const,
    sourceLanguage: 'all' as const,
    audioOnly: false,
  };
  const audioHref = collectionHref({ ...discoveryFilters, audioOnly: true });
  const moodShortcuts = [
    pick(language, 'iubire', 'love', 'amour', 'Liebe', 'amor', 'amore'),
    pick(language, 'dor', 'longing', 'nostalgie', 'Sehnsucht', 'añoranza', 'nostalgia'),
    pick(language, 'visuri', 'dreams', 'rêves', 'Träume', 'sueños', 'sogni'),
    pick(language, 'speranță', 'hope', 'espoir', 'Hoffnung', 'esperanza', 'speranza'),
    pick(language, 'melancolie', 'melancholy', 'mélancolie', 'Melancholie', 'melancolía', 'malinconia'),
  ].map(mood => ({ mood, href: collectionHref({ ...discoveryFilters, q: mood }) }));
  const searchLabel = pick(
    language,
    'Caută în Poetio',
    'Search Poetio',
    'Rechercher dans Poetio',
    'Poetio durchsuchen',
    'Buscar en Poetio',
    'Cerca in Poetio',
  );
  const playlist = playlists.find(p => p.id === filters.playlist);
  const [panel, setPanel] = useState<'browse' | 'search'>();
  function togglePanel(name: 'browse' | 'search') {
    const open = panel !== name;
    setPanel(open ? name : undefined);
    if (open && name === 'search')
      requestAnimationFrame(() =>
        document.querySelector<HTMLInputElement>('.collection-search input[type=search]')?.focus(),
      );
  }
  const [reading, setReading] = useState(false);
  const [continuous, setContinuous] = useState(!!playlist);
  const [playId, setPlayId] = useState<string>();
  const lastEmptySearch = useRef('');
  const [selectedId, setSelectedId] = useState(initialPoem);
  // ?poem= holds the poem's title address; older links hold its id. Both name the same poem.
  const selected = poems.find(poem => namesPoem(selectedId, poem.id)) ?? poems[0];
  const preferences = usePoemReadingPreferences();
  const recording = selected && poemRecording(selected, selected.language);
  useEffect(() => {
    const restore = () => {
      setPanel(undefined);
      setReading(false);
      setPlayId(undefined);
      setSelectedId(new URL(location.href).searchParams.get('poem') ?? initialPoem);
    };
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, [initialPoem]);
  const current = selected?.id;
  const selectedArtwork = selected ? poetioArtworkFor(`${selected.theme || ''} ${selected.title}`) : undefined;
  const selectedIsDaily = Boolean(selected && explore.daily?.id === selected.id);
  const curatedPlaylists = playlists.map(item => {
    const artwork =
      item.id === 'amintiri'
        ? poetioArtworkFor('memorie')
        : poetioArtworkFor(item.id === 'noapte' ? 'noapte stele' : 'iubire primavara');
    const description =
      item.id === 'iubire'
        ? pick(
            language,
            'Versuri despre întâlnire, dor și apropiere.',
            'Verses about meeting, longing and closeness.',
            'Des vers sur la rencontre, le désir et la proximité.',
            'Verse über Begegnung, Sehnsucht und Nähe.',
            'Versos sobre encuentros, anhelo y cercanía.',
            'Versi su incontri, desiderio e vicinanza.',
          )
        : item.id === 'noapte'
          ? pick(
              language,
              'Poeme pentru orele târzii și gândurile care rămân.',
              'Poems for late hours and thoughts that stay.',
              'Des poèmes pour les heures tardives et les pensées qui restent.',
              'Gedichte für späte Stunden und bleibende Gedanken.',
              'Poemas para las horas tardías y los pensamientos que permanecen.',
              'Poesie per le ore tarde e i pensieri che restano.',
            )
          : pick(
              language,
              'Amintiri, timp și locurile în care ne întoarcem.',
              'Memory, time and the places we return to.',
              'Mémoire, temps et lieux où l’on revient.',
              'Erinnerung, Zeit und Orte, zu denen wir zurückkehren.',
              'Memoria, tiempo y lugares a los que volvemos.',
              'Memoria, tempo e luoghi in cui torniamo.',
            );
    return {
      id: item.id,
      label: item.label(language),
      description,
      href: collectionHref({ ...discoveryFilters, playlist: item.id }),
      artwork,
    };
  });
  const { position, previous, next, nextAudio } = collectionNeighbors(poems, current, explore);
  useCollectionMetadata(selectedId ? selected : undefined, language, selected && explore.images?.[selected.id]);
  useEffect(() => {
    if (!filters.q || total !== 0) return;
    const key = `${language}:${filters.q}`;
    if (lastEmptySearch.current === key) return;
    lastEmptySearch.current = key;
    trackReading('search_empty', 'none', language);
  }, [filters.q, language, total]);
  useEffect(() => {
    if (!current) return;
    const active = document.querySelector<HTMLElement>('.collection-titles [aria-current]');
    if (
      active &&
      active.offsetParent &&
      active.parentElement &&
      active.parentElement.scrollHeight > active.parentElement.clientHeight
    )
      active.parentElement.scrollTop = Math.max(0, active.offsetTop - active.parentElement.clientHeight / 2);
  }, [current]);
  function choose(id: string, href: string, play = false) {
    if (!play) trackReading('select', id, language);
    if (!poems.some(item => item.id === id)) {
      if (play) continueQueue(id);
      location.assign(href);
      return;
    }
    setPanel(undefined);
    history.pushState(history.state, '', href);
    setPlayId(play ? id : undefined);
    setSelectedId(id);
    if (matchMedia('(max-width:760px)').matches) setReading(true);
    requestAnimationFrame(() => {
      const article = document.getElementById('selected-poem');
      if (article && matchMedia('(max-width:760px)').matches) {
        article.focus({ preventScroll: true });
        const target = document.getElementById(filtered ? 'collection-reader' : 'collection');
        if (filtered || (target && target.getBoundingClientRect().top < 0)) target?.scrollIntoView({ block: 'start' });
        return;
      }
      if (article && article.getBoundingClientRect().top < 0) article.scrollIntoView({ block: 'start' });
    });
  }
  function advance() {
    if (!continuous) return;
    const item = nextAudio;
    if (item) choose(item.id, collectionHref(filters, page, poemRef(item)), true);
    else setContinuous(false);
  }
  const jump = selected && filters.q && foldSearch(selected.content).includes(foldSearch(filters.q));
  const compact = !filtered && !!selected;
  const continuousControl = recording?.id && (
    <label className="continuous">
      <input type="checkbox" checked={continuous} onChange={e => setContinuous(e.target.checked)} />
      {pick(
        language,
        'Redare continuă',
        'Continuous playback',
        'Lecture continue',
        'Fortlaufende Wiedergabe',
        'Reproducción continua',
        'Riproduzione continua',
      )}
    </label>
  );
  const pagination = pages > 1 && <CollectionPagination filters={filters} page={page} pages={pages} />;
  function changeLanguage(value: SiteLanguage, fromPoem = false) {
    rememberSiteLanguage(value);
    const nextFilters = { ...filters, topic: '', theme: filters.topic || filters.theme, language: value };
    if ((fromPoem || selectedId) && selected) {
      // A translation filter may exclude this poem in the new language.
      const href = collectionPageHref(nextFilters, page, poemRef(selected));
      window.location.assign(href + (fromPoem ? '#poem-language' : '#collection-reader'));
    } else {
      window.location.assign(collectionHref(nextFilters, page, selectedId && selected ? poemRef(selected) : undefined));
    }
  }
  return (
    <>
      <a className="skip-link" href="#main">
        {copy.skip}
      </a>
      <SiteHeader language={language} onLanguageChange={changeLanguage} />
      <main id="main" lang={language}>
        <section
          id="collection"
          className="collection shell"
          data-compact={compact || undefined}
          data-panel={panel}
          aria-label={copy.poems}
        >
          <p className="collection-page-label">{copy.poems}</p>
          {pagination}
          {selected && (
            <nav
              className="poem-quick-nav"
              aria-label={pick(
                language,
                'Navigare în colecție',
                'Collection navigation',
                'Navigation dans la collection',
                'Sammlungsnavigation',
                'Navegación de la colección',
                'Navigazione della raccolta',
              )}
            >
              {compact && (
                <>
                  <button
                    type="button"
                    className="mobile-browse"
                    aria-expanded={panel === 'browse'}
                    aria-controls={pages > 1 ? 'collection-pages collection-controls' : 'collection-controls'}
                    onClick={() => togglePanel('browse')}
                  >
                    <span aria-hidden="true">☰ </span>
                    {pick(language, 'Răsfoiește', 'Browse', 'Parcourir', 'Stöbern', 'Explora', 'Sfoglia')}
                  </button>
                  <button
                    type="button"
                    className="mobile-search"
                    aria-expanded={panel === 'search'}
                    aria-controls="collection-controls"
                    onClick={() => togglePanel('search')}
                  >
                    {pick(language, 'Caută', 'Search', 'Rechercher', 'Suchen', 'Buscar', 'Cerca')}
                  </button>
                </>
              )}
              <a className="more-poems-link" href="#collection-controls">
                ←{' '}
                {pick(
                  language,
                  'Alte poeme',
                  'More poems',
                  'Autres poèmes',
                  'Weitere Gedichte',
                  'Más poemas',
                  'Altre poesie',
                )}
              </a>
              {filtered && !reading && (
                <button
                  type="button"
                  className="read-result"
                  onClick={() => choose(selected.id, collectionHref(filters, page, poemRef(selected)))}
                >
                  {pick(language, 'Citește', 'Read', 'Lire', 'Lesen', 'Leer', 'Leggi')}
                </button>
              )}
              {next && (
                <a
                  href={collectionHref(filters, page, poemRef(next))}
                  onClick={event => {
                    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                    event.preventDefault();
                    choose(next.id, event.currentTarget.href);
                  }}
                >
                  {compact && (
                    <span className="mobile-next">
                      {pick(language, 'Următorul', 'Next', 'Suivant', 'Weiter', 'Siguiente', 'Successivo')}
                    </span>
                  )}
                  <span className="full-next">
                    {pick(
                      language,
                      'Poemul următor',
                      'Next poem',
                      'Poème suivant',
                      'Nächstes Gedicht',
                      'Poema siguiente',
                      'Poesia successiva',
                    )}
                  </span>{' '}
                  →
                </a>
              )}
            </nav>
          )}
          {!filtered && selected && selectedArtwork && (
            <section className="collection-opening" aria-label={copy.poems}>
              <div className={`collection-feature-art tone-${selectedArtwork.tone}`}>
                <img
                  {...responsiveImage(selectedArtwork.src)}
                  alt=""
                  sizes="(max-width:760px) 72px, 42vw"
                  fetchPriority="high"
                  decoding="async"
                />
                <span className="collection-feature-mark" aria-hidden="true">
                  ✳
                </span>
                <span className="collection-feature-caption" lang={selected.language}>
                  Poetio · {selected.theme || copy.poems}
                </span>
              </div>
              <div className="collection-feature-copy">
                <p className="eyebrow">
                  {selectedIsDaily
                    ? pick(
                        language,
                        'Poemul zilei',
                        'Poem of the day',
                        'Poème du jour',
                        'Gedicht des Tages',
                        'Poema del día',
                        'Poesia del giorno',
                      )
                    : pick(
                        language,
                        'O lectură pentru acum',
                        'A poem for now',
                        'Un poème à lire',
                        'Ein Gedicht für jetzt',
                        'Un poema para ahora',
                        'Una poesia per adesso',
                      )}
                </p>
                {selected.theme && <p className="feature-theme">{selected.theme}</p>}
                <h2 lang={selected.language}>{selected.title}</h2>
                <nav
                  className="collection-feature-actions"
                  aria-label={pick(
                    language,
                    'Acțiuni pentru poem',
                    'Poem actions',
                    'Actions du poème',
                    'Gedichtaktionen',
                    'Acciones del poema',
                    'Azioni per la poesia',
                  )}
                >
                  <a className="feature-action-primary" href="#selected-poem">
                    {pick(
                      language,
                      'Deschide poemul',
                      'Open the poem',
                      'Ouvrir le poème',
                      'Gedicht öffnen',
                      'Abrir el poema',
                      'Apri la poesia',
                    )}
                  </a>
                  {recording?.id ? (
                    <button
                      type="button"
                      onClick={() => {
                        document.querySelector<HTMLButtonElement>('#selected-poem .poem-audio-toggle')?.click();
                        document
                          .getElementById('selected-poem')
                          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }}
                    >
                      {pick(language, 'Ascultă', 'Listen', 'Écouter', 'Anhören', 'Escuchar', 'Ascolta')}{' '}
                      <span aria-hidden="true">▶</span>
                    </button>
                  ) : (
                    <a href={audioHref}>
                      {pick(
                        language,
                        'Liste audio',
                        'Audio lists',
                        'Listes audio',
                        'Hörlisten',
                        'Listas de audio',
                        'Liste audio',
                      )}
                    </a>
                  )}
                </nav>
                <nav
                  className="collection-mood-shortcuts"
                  id="mood-shortcuts"
                  aria-label={pick(
                    language,
                    'Poeme după stare',
                    'Poems by mood',
                    'Poèmes par humeur',
                    'Gedichte nach Stimmung',
                    'Poemas por estado de ánimo',
                    'Poesie per stato d’animo',
                  )}
                >
                  {moodShortcuts.map(({ mood, href }) => (
                    <a key={mood} href={href}>
                      {mood}
                    </a>
                  ))}
                </nav>
              </div>
            </section>
          )}
          <div className="collection-reader" id="collection-reader">
            <aside className="collection-sidebar" data-filtered={filtered} data-reading={reading}>
              <div className="collection-controls" id="collection-controls">
                <form
                  className="collection-search"
                  action="/#collection"
                  method="get"
                  role="search"
                  aria-label={searchLabel}
                >
                  <input type="hidden" name="lang" value={language} />
                  <input
                    type="search"
                    name="q"
                    defaultValue={filters.q}
                    maxLength={120}
                    aria-label={searchLabel}
                    placeholder={searchLabel + '…'}
                    enterKeyHint="search"
                  />
                  <button type="submit" className="secondary-button">
                    {pick(language, 'Caută', 'Search', 'Rechercher', 'Suchen', 'Buscar', 'Cerca')}
                  </button>
                </form>
                <details className="collection-filters">
                  <summary>
                    {pick(
                      language,
                      'Filtrează poeme',
                      'Filter poems',
                      'Filtrer les poèmes',
                      'Gedichte filtern',
                      'Filtrar poemas',
                      'Filtra poesie',
                    )}
                  </summary>
                  <form action="/" method="get">
                    <input type="hidden" name="lang" value={language} />
                    {filters.q && <input type="hidden" name="q" value={filters.q} />}
                    <label>
                      {pick(language, 'Temă', 'Theme', 'Thème', 'Thema', 'Tema', 'Tema')}
                      <select name="theme" defaultValue={filters.theme}>
                        <option value="">
                          {pick(
                            language,
                            'Toate temele',
                            'All themes',
                            'Tous les thèmes',
                            'Alle Themen',
                            'Todos los temas',
                            'Tutti i temi',
                          )}
                        </option>
                        {collection.themes.map(theme => (
                          <option key={theme.key} value={theme.label}>
                            {theme.label} ({theme.count})
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      {pick(
                        language,
                        'Limba originală',
                        'Original language',
                        'Langue originale',
                        'Originalsprache',
                        'Idioma original',
                        'Lingua originale',
                      )}
                      <select name="source" defaultValue={filters.sourceLanguage}>
                        <option value="all">
                          {pick(language, 'Oricare', 'Any', 'Toutes', 'Alle', 'Cualquiera', 'Qualsiasi')}
                        </option>
                        {(['ro', 'en-US'] as const).map(item => (
                          <option key={item} value={item}>
                            {new Intl.DisplayNames([language], { type: 'language' }).of(item)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      {pick(
                        language,
                        'Traducere',
                        'Translation',
                        'Traduction',
                        'Übersetzung',
                        'Traducción',
                        'Traduzione',
                      )}
                      <select name="translation" defaultValue={filters.translation}>
                        <option value="all">
                          {pick(language, 'Oricare', 'Any', 'Toutes', 'Alle', 'Cualquiera', 'Qualsiasi')}
                        </option>
                        <option value="with">
                          {pick(
                            language,
                            'Cu traducere',
                            'With translation',
                            'Avec traduction',
                            'Mit Übersetzung',
                            'Con traducción',
                            'Con traduzione',
                          )}
                        </option>
                        <option value="without">
                          {pick(
                            language,
                            'Fără traducere',
                            'Without translation',
                            'Sans traduction',
                            'Ohne Übersetzung',
                            'Sin traducción',
                            'Senza traduzione',
                          )}
                        </option>
                      </select>
                    </label>
                    <label className="audio-filter">
                      <input type="checkbox" name="audio" value="1" defaultChecked={filters.audioOnly} />
                      {pick(
                        language,
                        'Doar cu înregistrare audio',
                        'Audio recordings only',
                        'Avec enregistrement audio',
                        'Nur mit Audioaufnahme',
                        'Solo con audio',
                        'Solo con audio',
                      )}
                    </label>
                    <button className="secondary-button" type="submit">
                      {pick(
                        language,
                        'Aplică filtrele',
                        'Apply filters',
                        'Appliquer',
                        'Filter anwenden',
                        'Aplicar filtros',
                        'Applica filtri',
                      )}
                    </button>
                  </form>
                </details>
                {compact && continuousControl}
                <CollectionMenu collection={collection} explore={explore} selectedId={selected?.id} />
                {playlist && selected && (
                  <strong className="playlist-heading">
                    ♫ {playlist.label(language)} · {(page - 1) * POEM_PAGE_SIZE + position + 1}/{total}
                  </strong>
                )}
                <p className="collection-results" role="status">
                  {total
                    ? pick(
                        language,
                        resultCount(total, (page - 1) * POEM_PAGE_SIZE + 1, (page - 1) * POEM_PAGE_SIZE + poems.length),
                        `${(page - 1) * POEM_PAGE_SIZE + 1}–${(page - 1) * POEM_PAGE_SIZE + poems.length} of ${total} poems`,
                        `${(page - 1) * POEM_PAGE_SIZE + 1}–${(page - 1) * POEM_PAGE_SIZE + poems.length} sur ${total} poèmes`,
                        `${(page - 1) * POEM_PAGE_SIZE + 1}–${(page - 1) * POEM_PAGE_SIZE + poems.length} von ${total} Gedichten`,
                        `${(page - 1) * POEM_PAGE_SIZE + 1}–${(page - 1) * POEM_PAGE_SIZE + poems.length} de ${total} poemas`,
                        `${(page - 1) * POEM_PAGE_SIZE + 1}–${(page - 1) * POEM_PAGE_SIZE + poems.length} di ${total} poesie`,
                      )
                    : pick(language, '0 poeme', '0 poems', '0 poème', '0 Gedichte', '0 poemas', '0 poesie')}
                </p>
                {filtered && (
                  <a className="collection-reset" href={reset}>
                    {pick(
                      language,
                      'Vezi toate poemele',
                      'View all poems',
                      'Voir tous les poèmes',
                      'Alle Gedichte anzeigen',
                      'Ver todos los poemas',
                      'Vedi tutte le poesie',
                    )}
                  </a>
                )}
              </div>
              {filtered && selected && reading && (
                <button
                  type="button"
                  className="secondary-button results-toggle"
                  onClick={() => {
                    setReading(false);
                    requestAnimationFrame(() => {
                      const active = document.querySelector<HTMLElement>('.collection-titles [aria-current]');
                      active?.focus({ preventScroll: true });
                      active?.scrollIntoView({ block: 'nearest' });
                    });
                  }}
                >
                  {pick(language, 'Rezultate', 'Results', 'Résultats', 'Ergebnisse', 'Resultados', 'Risultati')} (
                  {total}) ↓
                </button>
              )}
              {selected && (
                <nav
                  className="collection-titles"
                  aria-label={pick(
                    language,
                    'Titlurile poemelor',
                    'Poem titles',
                    'Titres des poèmes',
                    'Gedichttitel',
                    'Títulos de los poemas',
                    'Titoli delle poesie',
                  )}
                >
                  {poems.map(poem => (
                    <a
                      className="poem-card"
                      data-poem-id={poem.id}
                      key={poem.id}
                      href={collectionHref(filters, page, poemRef(poem))}
                      lang={poem.language}
                      aria-current={poem.id === selected.id ? 'true' : undefined}
                      aria-controls="selected-poem"
                      onClick={event => {
                        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
                          return;
                        event.preventDefault();
                        choose(poem.id, event.currentTarget.href);
                      }}
                    >
                      {poem.title} {poem.match && <small> · {poem.match.language.toUpperCase()}</small>}
                    </a>
                  ))}
                </nav>
              )}
            </aside>
            {selected ? (
              <article
                key={selected.id}
                id="selected-poem"
                className="collection-detail"
                aria-labelledby="selected-poem-title"
                tabIndex={0}
              >
                <LanguageSelector language={language} onChange={value => changeLanguage(value, true)} compact forPoem />
                <div className="collection-poem-heading">
                  {compact && selectedArtwork && (
                    <img
                      className="mobile-poem-art"
                      {...responsiveImage(selectedArtwork.src)}
                      decoding="async"
                      loading="lazy"
                      alt=""
                      width={72}
                      height={89}
                      sizes="72px"
                    />
                  )}
                  <div className="poem-identity">
                    {compact && selected.theme && (
                      <p className="mobile-poem-theme" lang={selected.language}>
                        {selected.theme}
                      </p>
                    )}
                    <h1 id="selected-poem-title" lang={selected.language}>
                      <a
                        href={poemHref(
                          selected.path,
                          selected.language,
                          collectionHref(filters, page, poemRef(selected)),
                        )}
                      >
                        <Verses text={selected.title} query={jump ? '' : filters.q} />
                      </a>
                    </h1>
                    {compact && selected.author && <p className="mobile-poem-author">{selected.author}</p>}
                  </div>
                  <div className="poem-actions">
                    {recording?.id && (
                      <PoemAudioPlayer
                        compactControl
                        queueId={selected.id}
                        startPlaying={playId === selected.id}
                        onResume={() => setContinuous(true)}
                        onEnded={advance}
                        audioId={recording.id}
                        title={selected.title}
                        language={language}
                        recording={recording.language}
                      />
                    )}
                    <div className="mobile-save">
                      <FavoriteButton poemId={selected.id} language={language} />
                    </div>
                  </div>
                </div>
                {continuousControl}
                {selected.language !== language && (
                  <p className="original-language-note">
                    {pick(
                      language,
                      'Traducere indisponibilă. Original în',
                      'Translation unavailable. Original in',
                      'Traduction indisponible. Original en',
                      'Keine Übersetzung. Original auf',
                      'Traducción no disponible. Original en',
                      'Traduzione non disponibile. Originale in',
                    )}{' '}
                    <a
                      href={poemHref(
                        selected.path,
                        selected.language,
                        collectionHref(filters, page, poemRef(selected)),
                      )}
                    >
                      {new Intl.DisplayNames([language], { type: 'language' }).of(selected.language)}
                    </a>
                    .
                  </p>
                )}
                {selected.match && (
                  <aside className="verse-excerpt">
                    <a
                      href={
                        collectionPageHref(
                          {
                            ...filters,
                            translation: 'all',
                            theme: '',
                            topic: '',
                            playlist: undefined,
                            language: selected.match.language,
                          },
                          1,
                          poemRef(selected),
                        ) + '#verse-match'
                      }
                    >
                      {new Intl.DisplayNames([language], { type: 'language' }).of(selected.match.language)} ↗
                    </a>
                    <div lang={selected.match.language}>
                      <Verses text={selected.match.excerpt} query={filters.q} />
                    </div>
                  </aside>
                )}
                <p
                  className="poem-text-frame collection-verses poem-reading-text"
                  data-width={preferences.width}
                  style={{ fontSize: `${preferences.textSize}rem`, lineHeight: preferences.spacing }}
                  lang={selected.language}
                >
                  <Verses text={selected.content} query={filters.q} />
                </p>
                <div className="poem-steps">
                  {[previous, next].map((item, i) => {
                    const targetPage = i ? page + 1 : page - 1;
                    if (!item && (!filtered || targetPage < 1 || targetPage > pages)) return null;
                    const href = item
                      ? collectionHref(filters, page, poemRef(item))
                      : collectionPageHref(filters, targetPage) + (i ? '' : '&last=1') + '#collection-reader';
                    return (
                      <a
                        key={i}
                        href={href}
                        rel={i ? 'next' : 'prev'}
                        onClick={e => {
                          if (!item || e.button !== 0 || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
                          e.preventDefault();
                          choose(item.id, href);
                          requestAnimationFrame(() => document.getElementById('selected-poem')?.focus());
                        }}
                      >
                        {i ? '' : '← '}
                        {item?.title ||
                          (i
                            ? pick(language, 'Următorul', 'Next', 'Suivant', 'Weiter', 'Siguiente', 'Successivo')
                            : copy.previous)}
                        {i ? ' →' : ''}
                      </a>
                    );
                  })}
                </div>
                <RelatedLinks items={recommendations?.[selected.id]} language={language} />
                <PoemComments poemId={selected.id} language={language} discussionFirst />
              </article>
            ) : (
              <div className="collection-empty">
                <p>
                  {explore.related.length
                    ? pick(
                        language,
                        'Rezultate în alte secțiuni',
                        'Results in other sections',
                        'Résultats dans d’autres sections',
                        'Ergebnisse in anderen Bereichen',
                        'Resultados en otras secciones',
                        'Risultati in altre sezioni',
                      )
                    : filters.q
                      ? pick(
                          language,
                          `Niciun poem nu conține „${filters.q}”. Încearcă alt cuvânt.`,
                          `No poem contains “${filters.q}”. Try another word.`,
                          `Aucun poème ne contient « ${filters.q} ». Essayez un autre mot.`,
                          `Kein Gedicht enthält „${filters.q}“. Versuchen Sie ein anderes Wort.`,
                          `Ningún poema contiene «${filters.q}». Prueba otra palabra.`,
                          `Nessuna poesia contiene «${filters.q}». Prova un’altra parola.`,
                        )
                      : filtered
                        ? pick(
                            language,
                            'Niciun poem nu corespunde filtrelor.',
                            'No poems match these filters.',
                            'Aucun poème ne correspond à ces filtres.',
                            'Keine Gedichte entsprechen diesen Filtern.',
                            'Ningún poema coincide con estos filtros.',
                            'Nessuna poesia corrisponde a questi filtri.',
                          )
                        : copy.empty}
                </p>
                {canAdmin && !filtered && (
                  <a href="/admin" className="primary-button">
                    {copy.addFirst}
                  </a>
                )}
              </div>
            )}
          </div>
          {!filtered && curatedPlaylists.length > 0 && (
            <section className="curated-collections" aria-labelledby="curated-collections-title">
              <div className="curated-heading">
                <div>
                  <p className="eyebrow">
                    {pick(
                      language,
                      'Răsfoire editorială',
                      'Curated reading',
                      'Sélection éditoriale',
                      'Leseauswahl',
                      'Selección editorial',
                      'Letture selezionate',
                    )}
                  </p>
                  <h2 id="curated-collections-title">
                    {pick(
                      language,
                      'Colecții alese',
                      'Selected collections',
                      'Collections choisies',
                      'Ausgewählte Sammlungen',
                      'Colecciones seleccionadas',
                      'Raccolte scelte',
                    )}
                  </h2>
                </div>
                <p>
                  {pick(
                    language,
                    'Intră într-o temă și urmează versurile.',
                    'Enter a theme and follow the poems.',
                    'Entrez dans un thème et suivez les poèmes.',
                    'Entdecke ein Thema und folge den Gedichten.',
                    'Entra en un tema y sigue los poemas.',
                    'Entra in un tema e segui le poesie.',
                  )}
                </p>
              </div>
              <div className="curated-grid">
                {curatedPlaylists.map(item => (
                  <a className={`curated-card tone-${item.artwork.tone}`} key={item.id} href={item.href}>
                    <span className="curated-art">
                      <img
                        {...responsiveImage(item.artwork.src)}
                        alt=""
                        sizes="(max-width:760px) 82vw, 28vw"
                        loading="lazy"
                        decoding="async"
                      />
                      <span className="curated-mark" aria-hidden="true">
                        ✳
                      </span>
                    </span>
                    <span className="curated-copy">
                      <span className="eyebrow">
                        {pick(language, 'Colecție', 'Collection', 'Collection', 'Sammlung', 'Colección', 'Raccolta')}
                      </span>
                      <strong>{item.label}</strong>
                      <span>{item.description}</span>
                      <span className="curated-open">
                        {pick(
                          language,
                          'Deschide selecția',
                          'Explore collection',
                          'Découvrir la collection',
                          'Sammlung öffnen',
                          'Ver colección',
                          'Apri la raccolta',
                        )}{' '}
                        ↗
                      </span>
                    </span>
                  </a>
                ))}
              </div>
            </section>
          )}
        </section>
        <div className="closing shell">
          <img
            className="closing-art"
            {...responsiveImage('/assets/poetio-balloons.png')}
            alt=""
            decoding="async"
            width={2048}
            height={683}
            sizes="(max-width:760px) 100vw, 1320px"
            loading="lazy"
          />
          <span aria-hidden="true">✳</span>
          <p>
            {copy.closing}
            <br />
            {copy.closingFor} <em>{copy.unwritten}</em>
          </p>
        </div>
      </main>
      <footer className="site-footer shell">
        <a className="wordmark" href={withSiteLanguage('/', language)}>
          Poetio<span aria-hidden="true">✳</span>
        </a>
        <p>
          {copy.count(explore.titleCount || total)}. {copy.footer} ·{' '}
          <a href={withSiteLanguage('/feed.xml', language)}>RSS</a> · <LegalLinks language={language} />
        </p>
        <a className="back-top" href="#">
          {copy.back} <span aria-hidden="true">↑</span>
        </a>
      </footer>
    </>
  );
}

function CollectionPagination({ filters, page, pages }: Pick<PoemCollection, 'filters' | 'page' | 'pages'>) {
  const { language } = filters;
  return (
    <nav
      className="collection-pagination"
      id="collection-pages"
      aria-label={pick(
        language,
        'Paginile colecției',
        'Collection pages',
        'Pages de la collection',
        'Seiten der Sammlung',
        'Páginas de la colección',
        'Pagine della collezione',
      )}
    >
      {page > 1 && (
        <a className="secondary-button" rel="prev" href={collectionPageHref(filters, page - 1) + '#collection-reader'}>
          {pick(
            language,
            '← Pagina anterioară',
            '← Previous page',
            '← Page précédente',
            '← Vorherige Seite',
            '← Página anterior',
            '← Pagina precedente',
          )}
        </a>
      )}
      <span aria-current="page">
        <strong>
          {pick(language, 'Pagina', 'Page', 'Page', 'Seite', 'Página', 'Pagina')} {page}
        </strong>{' '}
        {pick(language, 'din', 'of', 'sur', 'von', 'de', 'di')} {pages}
      </span>
      {page < pages && (
        <a className="secondary-button" rel="next" href={collectionPageHref(filters, page + 1) + '#collection-reader'}>
          {pick(
            language,
            'Pagina următoare →',
            'Next page →',
            'Page suivante →',
            'Nächste Seite →',
            'Página siguiente →',
            'Pagina successiva →',
          )}
        </a>
      )}
    </nav>
  );
}
