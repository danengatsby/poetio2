'use client';
import { ListMusic } from 'lucide-react';
import { useReader } from './reader-account';
import { trackReading } from './visit-tracker';
import { useRef, useState } from 'react';
import { type Discovery, playlists } from '@/lib/discovery';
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
  const titles = explore.titles.filter(item => !saved || favorites.includes(item.id));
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
    `Răsfoiește ${explore.titles.length} de poeme`,
    `Browse ${explore.titles.length} poems`,
    `Parcourir les ${explore.titles.length} poèmes`,
    `${explore.titles.length} Gedichte ansehen`,
    `Explora ${explore.titles.length} poemas`,
    `Sfoglia ${explore.titles.length} poesie`,
  );
  const favoriteLabel = pick(l, 'Favorite', 'Favorites', 'Favoris', 'Favoriten', 'Favoritos', 'Preferiti');
  function open(onlySaved: boolean, audio = false) {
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
      <dialog ref={dialog} className="reader-dialog" aria-label={saved ? favoriteLabel : titleLabel}>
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
            {moods
              .filter(mood => !collection.themes.some(t => t.label.toLowerCase() === mood.toLowerCase()))
              .map(mood => (
                <a key={mood} href={collectionHref({ ...all, q: mood })}>
                  {mood}
                </a>
              ))}
            {collection.themes.map(t => (
              <a key={t.key} href={collectionHref({ ...all, topic: t.key })}>
                {t.label} ({t.count})
              </a>
            ))}
          </div>
        )}
        {saved && !titles.length && (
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
