'use client';
import { ListMusic } from 'lucide-react';
import { useReader } from './reader-account';
import { trackReading } from './visit-tracker';
import { useEffect, useRef, useState } from 'react';
import { type Discovery, type TitleEntry, playlists } from '@/lib/discovery';
import { collectionHref, type PoemCollection } from '@/lib/poem-collection';
import { poemRef } from '@/lib/poem-path';
import { pick, withSiteLanguage } from '@/lib/site-language';
import { useFavorites } from './reading-tools';

export default function CollectionMenu({
  explore,
  collection,
  selectedId,
}: {
  explore: Discovery;
  collection: PoemCollection;
  selectedId?: string;
}) {
  const { filters } = collection,
    l = filters.language;
  const all = {
    ...filters,
    playlist: undefined,
    theme: '',
    topic: '',
    translation: 'all' as const,
    sourceLanguage: 'all' as const,
    audioOnly: false,
    q: '',
  };
  const dialog = useRef<HTMLDialogElement>(null);
  const [showRelated, setShowRelated] = useState(false);
  const [saved, setSaved] = useState(false);
  const favorites = useFavorites();
  const { reader } = useReader();
  const [opened, setOpened] = useState(false);
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const [attempt, retry] = useState(0);
  const [result, setResult] = useState<{ key: string; titles: TitleEntry[]; more: boolean; failed?: boolean }>();
  const request = JSON.stringify({ language: l, query: search, offset, ids: saved ? favorites : undefined });
  useEffect(() => {
    if (!opened) return;
    const controller = new AbortController();
    const timer = window.setTimeout(
      async () => {
        try {
          const res = await fetch('/api/collection/titles', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: request,
            signal: controller.signal,
          });
          if (!res.ok) throw new Error();
          const data = await res.json();
          if (!controller.signal.aborted) setResult({ ...data, key: request });
        } catch {
          if (!controller.signal.aborted) setResult({ titles: [], more: false, key: request, failed: true });
        }
      },
      search ? 200 : 0,
    );
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [opened, request, search, attempt]);
  const loaded = result?.key === request ? result : undefined;
  const titles = loaded?.titles ?? [];
  const titleLabel = pick(
    l,
    'Toate poemele',
    'All poems',
    'Tous les poèmes',
    'Alle Gedichte',
    'Todos los poemas',
    'Tutte le poesie',
  );
  const browseLabel = pick(
    l,
    `Răsfoiește ${explore.titleCount} de poeme`,
    `Browse ${explore.titleCount} poems`,
    `Parcourir les ${explore.titleCount} poèmes`,
    `${explore.titleCount} Gedichte ansehen`,
    `Explora ${explore.titleCount} poemas`,
    `Sfoglia ${explore.titleCount} poesie`,
  );
  const favoriteLabel = pick(l, 'Favorite', 'Favorites', 'Favoris', 'Favoriten', 'Favoritos', 'Preferiti');
  function open(onlySaved: boolean, audio = false) {
    setOpened(true);
    setOffset(0);
    setSearch('');
    setResult(undefined);
    setSaved(onlySaved);
    dialog.current?.showModal();
    requestAnimationFrame(() => {
      if (audio) {
        dialog.current?.querySelector<HTMLElement>('#audio-lists a')?.focus();
        return;
      }
      const active = dialog.current?.querySelector('a[aria-current]');
      if (active) active.scrollIntoView({ block: 'nearest' });
      else if (dialog.current) dialog.current.scrollTop = 0;
    });
  }
  const { related, suggestion } = explore;
  const moods = [
    pick(l, 'iubire', 'love', 'amour', 'Liebe', 'amor', 'amore'),
    pick(l, 'dor', 'longing', 'nostalgie', 'Sehnsucht', 'añoranza', 'nostalgia'),
    pick(l, 'vis', 'dream', 'rêve', 'Traum', 'sueño', 'sogno'),
    pick(l, 'speranță', 'hope', 'espoir', 'Hoffnung', 'esperanza', 'speranza'),
    pick(l, 'melancolie', 'melancholy', 'mélancolie', 'Melancholie', 'melancolía', 'malinconia'),
  ];
  return (
    <>
      <div className="reader-shortcuts">
        <button type="button" className="browse-poems" onClick={() => open(false)}>
          {browseLabel}
        </button>
        <button type="button" onClick={() => open(true)}>
          {favoriteLabel}
          {favorites.length ? ' (' + favorites.length + ')' : ''}
        </button>
        <button
          type="button"
          aria-label={pick(
            l,
            'Liste audio',
            'Playlists',
            'Listes audio',
            'Wiedergabelisten',
            'Listas de audio',
            'Playlist',
          )}
          onClick={() => open(false, true)}
        >
          <ListMusic size={16} aria-hidden="true" />
          {pick(l, 'Liste audio', 'Playlists', 'Listes audio', 'Playlists', 'Listas de audio', 'Playlist')}
        </button>
      </div>
      <dialog
        onClose={() => setOpened(false)}
        ref={dialog}
        className="reader-dialog"
        aria-label={saved ? favoriteLabel : titleLabel}
      >
        <div className="dialog-top">
          {saved ? favoriteLabel : titleLabel}
          <button
            type="button"
            aria-label={pick(l, 'Închide', 'Close', 'Fermer', 'Schließen', 'Cerrar', 'Chiudi')}
            onClick={() => dialog.current?.close()}
          >
            ×
          </button>
        </div>
        {!saved && (
          <>
            <h3>
              {pick(
                l,
                'Liste audio',
                'Playlists',
                'Listes audio',
                'Wiedergabelisten',
                'Listas de audio',
                'Playlist audio',
              )}
            </h3>
            <div id="audio-lists" className="reader-topics">
              {playlists.map(item => (
                <a
                  key={item.id}
                  onClick={() => trackReading('playlist', item.id, l)}
                  href={collectionHref({ ...all, playlist: item.id })}
                >
                  {item.label(l)}
                </a>
              ))}
            </div>
          </>
        )}
        {!saved && (
          <div className="reader-topics">
            <h3>
              {pick(
                l,
                'Caută în versuri',
                'Search the poems',
                'Rechercher dans les poèmes',
                'Gedichte durchsuchen',
                'Buscar en los poemas',
                'Cerca nelle poesie',
              )}
            </h3>
            {moods
              .filter(mood => !collection.themes.some(t => t.label.toLowerCase() === mood.toLowerCase()))
              .map(mood => (
                <a key={mood} href={collectionHref({ ...all, q: mood })}>
                  {mood}
                </a>
              ))}
            {collection.themes.length > 0 && (
              <h3>
                {pick(
                  l,
                  'Teme editoriale',
                  'Editorial themes',
                  'Thèmes éditoriaux',
                  'Redaktionelle Themen',
                  'Temas editoriales',
                  'Temi editoriali',
                )}
              </h3>
            )}
            {collection.themes.map(t => (
              <a key={t.key} href={collectionHref({ ...filters, theme: '', topic: t.key })}>
                {t.label} ({t.count})
              </a>
            ))}
          </div>
        )}
        {opened && (
          <>
            <label className="directory-search">
              {pick(
                l,
                'Caută în titluri',
                'Search titles',
                'Rechercher un titre',
                'Titel suchen',
                'Buscar títulos',
                'Cerca titoli',
              )}
              <input
                type="search"
                value={search}
                maxLength={120}
                onChange={event => {
                  setSearch(event.target.value);
                  setOffset(0);
                }}
              />
            </label>
            {!loaded && (
              <p role="status">
                {pick(l, 'Se încarcă…', 'Loading…', 'Chargement…', 'Laden…', 'Cargando…', 'Caricamento…')}
              </p>
            )}
            {loaded?.failed && (
              <button
                type="button"
                onClick={() => {
                  setResult(undefined);
                  retry(n => n + 1);
                }}
              >
                {pick(l, 'Reîncearcă', 'Retry', 'Réessayer', 'Erneut versuchen', 'Reintentar', 'Riprova')}
              </button>
            )}
            {loaded && !loaded.failed && !titles.length && (search || !saved) && (
              <p role="status">
                {pick(l, 'Niciun titlu', 'No titles', 'Aucun titre', 'Keine Titel', 'Ningún título', 'Nessun titolo')}
              </p>
            )}
            {saved && !search && loaded && !loaded.failed && !titles.length && (
              <p>
                {reader
                  ? pick(
                      l,
                      'Salvează un poem în cont pentru a-l regăsi aici.',
                      'Save a poem to your account to find it here.',
                      'Enregistrez un poème pour le retrouver ici.',
                      'Speichere ein Gedicht, um es hier wiederzufinden.',
                      'Guarda un poema en tu cuenta para verlo aquí.',
                      'Salva una poesia per ritrovarla qui.',
                    )
                  : pick(
                      l,
                      'Folosește „Salvează” pentru a păstra poeme în acest browser.',
                      'Use Save to keep poems in this browser.',
                      'Enregistre des poèmes dans ce navigateur.',
                      'Speichere Gedichte in diesem Browser.',
                      'Guarda poemas en este navegador.',
                      'Salva poesie in questo browser.',
                    )}
              </p>
            )}
            {titles.map(item => (
              <a
                key={item.id}
                lang={item.language}
                aria-current={item.id === selectedId ? 'true' : undefined}
                href={collectionHref(all, 1, poemRef(item))}
                onClick={() => dialog.current?.close()}
              >
                {item.title}
              </a>
            ))}
            {loaded && (offset > 0 || loaded.more) && (
              <div className="directory-pages">
                <button
                  type="button"
                  disabled={!offset}
                  onClick={() => {
                    setOffset(n => Math.max(0, n - 50));
                    dialog.current?.querySelector('input')?.focus();
                  }}
                >
                  {pick(l, '← Înapoi', '← Previous', '← Précédent', '← Zurück', '← Anterior', '← Indietro')}
                </button>
                <span role="status">
                  {offset + 1}–{offset + titles.length}
                </span>
                <button
                  type="button"
                  disabled={!loaded.more}
                  onClick={() => {
                    setOffset(n => n + 50);
                    dialog.current?.querySelector('input')?.focus();
                  }}
                >
                  {pick(l, 'Înainte →', 'Next →', 'Suivant →', 'Weiter →', 'Siguiente →', 'Avanti →')}
                </button>
              </div>
            )}
          </>
        )}
      </dialog>
      {suggestion && (
        <a className="collection-reset" href={collectionHref({ ...all, q: suggestion })}>
          {pick(l, 'Ai vrut să scrii', 'Did you mean', 'Voulais-tu dire', 'Meintest du', 'Quisiste decir', 'Intendevi')}{' '}
          „{suggestion}”?
        </a>
      )}
      {related.length > 0 && (
        <>
          {collection.total > 0 && (
            <button
              type="button"
              className="more-sections"
              aria-expanded={showRelated}
              aria-controls="other-results"
              onClick={() => setShowRelated(v => !v)}
            >
              {pick(
                l,
                'Alte secțiuni',
                'Other sections',
                'Autres rubriques',
                'Andere Bereiche',
                'Otras secciones',
                'Altre sezioni',
              )}{' '}
              ({related.length}) {showRelated ? '↑' : '↓'}
            </button>
          )}
          <div className="related-results" id="other-results">
            {related.map(item => (
              <a href={withSiteLanguage(item.path, l)} key={item.path}>
                {item.kind === 'book'
                  ? pick(l, 'Carte', 'Book', 'Livre', 'Buch', 'Libro', 'Libro')
                  : item.kind === 'author'
                    ? pick(l, 'Autor', 'Author', 'Auteur', 'Autor', 'Autor', 'Autore')
                    : 'Video'}{' '}
                · {item.title}
              </a>
            ))}
          </div>
        </>
      )}
    </>
  );
}
