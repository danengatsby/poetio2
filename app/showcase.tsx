'use client';
// GET navigation keeps the reading selection in the URL.
import RelatedLinks from '@/app/related-links';
import type { Suggestion } from '@/db/related-reading';
import { useEffect, useState } from 'react';
import { collectionHref, collectionPageHref, POEM_PAGE_SIZE, type PoemCollection } from '@/lib/poem-collection';
import type { SiteLanguage } from '@/lib/poem-types';
import { pick, rememberSiteLanguage, siteCopy, withSiteLanguage } from '@/lib/site-language';
import { poemRecording } from '@/lib/poem-languages';
import PoemAudioPlayer from './poem-audio-player';
import './poem-reading.css';
import usePoemReadingPreferences from './use-poem-reading-preferences';
import PoemComments from './poem-comments';
import CollectionMenu from './collection-menu';
import ReadingTools, { Verses } from './reading-tools';
import { trackReading } from './visit-tracker';
import { playlists, resultCount, type Discovery } from '@/lib/discovery';
import { foldSearch } from '@/lib/search-normalization';
import SiteHeader from './site-header';
import LanguageSelector from './language-selector';
import { poemHref, siteIntro } from '@/lib/content-metadata';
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
  const filtered = Boolean(
    filters.playlist || filters.q || filters.theme || filters.topic || filters.translation !== 'all',
  );
  const reset = collectionHref({ ...filters, playlist: undefined, q: '', theme: '', topic: '', translation: 'all' });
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
  const [reading, setReading] = useState(false);
  const [continuous, setContinuous] = useState(!!playlist);
  const [playId, setPlayId] = useState<string>();
  const [selectedId, setSelectedId] = useState(initialPoem);
  // ?poem= holds the poem's title address; older links hold its id. Both name the same poem.
  const selected = poems.find(poem => namesPoem(selectedId, poem.id)) ?? poems[0];
  const preferences = usePoemReadingPreferences();
  const recording = selected && poemRecording(selected, selected.language);
  useEffect(() => {
    const restore = () => {
      setReading(false);
      setPlayId(undefined);
      setSelectedId(new URL(location.href).searchParams.get('poem') ?? initialPoem);
    };
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, [initialPoem]);
  const current = selected?.id;
  const titles = new Map(explore.titles.map(t => [t.id, t]));
  const sequence = !titles.size ? poems : (collection.sequence?.flatMap(id => titles.get(id) ?? []) ?? explore.titles);
  const position = sequence.findIndex(item => item.id === current);
  const previous = sequence[position - 1],
    next = sequence[position + 1];
  useEffect(() => {
    if (selected && selectedId) document.title = selected.title + ' — ' + selected.author + ' · Poetio';
    else if (!selectedId) document.title = siteIntro[language].title;
  }, [selected, selectedId, language]);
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
    history.pushState(history.state, '', href);
    setPlayId(play ? id : undefined);
    setSelectedId(id);
    if (matchMedia('(max-width:760px)').matches) setReading(true);
    requestAnimationFrame(() => {
      const article = document.getElementById('selected-poem');
      if (article && matchMedia('(max-width:760px)').matches) {
        article.focus({ preventScroll: true });
        document.getElementById('collection-reader')?.scrollIntoView({ block: 'start' });
        return;
      }
      if (article && article.getBoundingClientRect().top < 0) article.scrollIntoView({ block: 'start' });
    });
  }
  function advance() {
    if (!continuous) return;
    const item = sequence
      .slice(position + 1)
      .find(item => ('hasAudio' in item ? item.hasAudio : poemRecording(item, item.language).id));
    if (item) choose(item.id, collectionHref(filters, page, poemRef(item)), true);
    else setContinuous(false);
  }
  const jump = selected && filters.q && foldSearch(selected.content).includes(foldSearch(filters.q));
  const pagination = pages > 1 && <CollectionPagination filters={filters} page={page} pages={pages} />;
  function changeLanguage(value: SiteLanguage, fromPoem = false) {
    rememberSiteLanguage(value);
    const nextFilters = { ...filters, topic: '', theme: filters.topic || filters.theme, language: value };
    if (fromPoem && selected) {
      // A translation filter may exclude this poem in the new language.
      const href =
        filters.translation === 'all'
          ? collectionPageHref(nextFilters, page, poemRef(selected))
          : poemHref(selected.path, value, collectionHref(nextFilters, page, poemRef(selected)));
      window.location.assign(href + '#poem-language');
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
        <section id="collection" className="collection shell" aria-label={copy.poems}>
          <div className="collection-reader" id="collection-reader">
            <aside className="collection-sidebar" data-filtered={filtered} data-reading={reading}>
              <div className="collection-controls">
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
                <CollectionMenu collection={collection} explore={explore} selectedId={selected?.id} />
                {playlist && selected && (
                  <strong className="playlist-heading">
                    ♫ {playlist.label(language)} · {position + 1}/{total}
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
              {pagination}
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
                  <h1 id="selected-poem-title" lang={selected.language}>
                    <a href={poemHref(selected.path, language, collectionHref(filters, page, poemRef(selected)))}>
                      <Verses text={selected.title} query={jump ? '' : filters.q} />
                    </a>
                  </h1>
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
                </div>
                <div className="collection-byline">
                  {selected.author === 'Dan Enache' ? (
                    <a href={withSiteLanguage('/autor', language)}>{selected.author}</a>
                  ) : (
                    <span>{selected.author}</span>
                  )}
                  {explore.daily?.id === current && (
                    <strong>
                      {pick(
                        language,
                        'Poemul zilei',
                        'Poem of the day',
                        'Poème du jour',
                        'Gedicht des Tages',
                        'Poema del día',
                        'Poesia del giorno',
                      )}
                    </strong>
                  )}
                  {selected.theme && (
                    <a
                      href={collectionHref({ ...filters, q: '', topic: '', theme: selected.theme })}
                      lang={selected.language}
                    >
                      {selected.theme}
                    </a>
                  )}
                  {jump && (
                    <a className="verse-jump" href="#verse-match">
                      {pick(
                        language,
                        'Mergi la vers',
                        'Go to verse',
                        'Aller au vers',
                        'Zum Vers',
                        'Ir al verso',
                        'Vai al verso',
                      )}{' '}
                      ↓
                    </a>
                  )}
                  {selected.language !== language && (
                    <span>{selected.source_language === 'ro' ? copy.originalRomanian : copy.originalEnglish}</span>
                  )}
                </div>
                <ReadingTools poem={selected} language={language} />
                {selected.has_translation && (
                  <a
                    className="parallel-entry"
                    href={
                      poemHref(selected.path, language, collectionHref(filters, page, poemRef(selected))) +
                      '&parallel=' +
                      (selected.language === selected.source_language
                        ? selected.source_language === 'ro'
                          ? 'en-US'
                          : 'ro'
                        : selected.source_language) +
                      '#parallel'
                    }
                  >
                    {pick(
                      language,
                      'Lectură bilingvă',
                      'Bilingual reading',
                      'Lecture bilingue',
                      'Zweisprachig lesen',
                      'Lectura bilingüe',
                      'Lettura bilingue',
                    )}{' '}
                    ↗
                  </a>
                )}
                {recording?.id && (
                  <label className="continuous">
                    <input type="checkbox" checked={continuous} onChange={e => setContinuous(e.target.checked)} />{' '}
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
                  className="collection-verses poem-reading-text"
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
          {pagination}
        </section>
        <div className="closing shell">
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
          {copy.count(explore.titles.length || total)}. {copy.footer} ·{' '}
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
