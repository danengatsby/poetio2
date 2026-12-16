'use client';
import { catalogSummary } from '@/lib/catalog-summaries';
import { clockTime } from '@/lib/discovery';
import { contentPath } from '@/lib/content-metadata';
import '../content-detail.css';

// Use document navigation with the shared header.
import { useCallback, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogClose } from '@/components/ui/dialog';
import { videoPosterPath, type VideoWithCommentCount } from '@/lib/video-types';
import type { SiteLanguage } from '@/lib/poem-types';
import { pick, rememberSiteLanguage, siteCopy, withSiteLanguage } from '@/lib/site-language';
import SiteHeader from '../site-header';
import VideoPlayer from './video-player';
import VideoCover from './video-cover';
import { ReaderComments } from '../poem-comments';
import { commentCountLabel } from '@/lib/poem-comments';
import { foldSearch } from '@/lib/search-normalization';
import { videoThemeLabel } from '@/lib/video-metadata';
import './video.css';
import LegalLinks from '../legal-links';
import VideoLanguageBadges from './video-language-badges';

export default function VideoGallery({
  videos,
  initialLanguage,
  canAdmin,
  failed = false,
}: {
  videos: VideoWithCommentCount[];
  initialLanguage: SiteLanguage;
  canAdmin: boolean;
  failed?: boolean;
}) {
  const [language, setLanguage] = useState(initialLanguage);
  const router = useRouter();
  const [active, setActive] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const [themeFilter, setThemeFilter] = useState('all');
  const [subtitleFilter, setSubtitleFilter] = useState('all');
  const [durationFilter, setDurationFilter] = useState('all');
  const filterKey = [query, themeFilter, subtitleFilter, durationFilter].join('\u0000');
  const [visibleState, setVisibleState] = useState({ filterKey: '', count: 6 });
  const visibleCount = visibleState.filterKey === filterKey ? visibleState.count : 6;
  const [commentCounts, setCommentCounts] = useState<Record<string, number>>({});
  const trigger = useRef<HTMLButtonElement | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const reader = useRef<HTMLDivElement>(null);
  const copy = siteCopy[language];
  const current = active === null ? null : videos[active];
  const currentId = current?.id;
  const filteredVideos = videos
    .map((video, index) => ({ video, index }))
    .filter(({ video }) => {
      const search = foldSearch(query.trim());
      const searchable = foldSearch(
        `${video.title} ${catalogSummary(video, language)} ${video.description} ${video.author || ''}`,
      );
      if (search && !searchable.includes(search)) return false;
      if (themeFilter !== 'all' && !video.themes.some(theme => foldSearch(theme) === foldSearch(themeFilter)))
        return false;
      if (subtitleFilter === 'none' && video.has_subtitles) return false;
      if (subtitleFilter !== 'all' && subtitleFilter !== 'none') {
        if (!video.has_subtitles || video.subtitle_language !== subtitleFilter) return false;
      }
      if (durationFilter === 'short' && !(video.duration && video.duration <= 120)) return false;
      if (durationFilter === 'medium' && !(video.duration && video.duration > 120 && video.duration <= 240))
        return false;
      if (durationFilter === 'long' && !(video.duration && video.duration > 240)) return false;
      return true;
    });
  const visibleVideos = filteredVideos.slice(0, visibleCount);
  const availableSubtitleLanguages = [
    ...new Set(videos.filter(video => video.has_subtitles).map(video => video.subtitle_language)),
  ].sort();
  const availableThemes = [...new Set(videos.flatMap(video => video.themes))].sort((a, b) =>
    videoThemeLabel(a, language).localeCompare(videoThemeLabel(b, language), language),
  );
  const filtersActive = Boolean(query || themeFilter !== 'all' || subtitleFilter !== 'all' || durationFilter !== 'all');
  const currentVisibleIndex = filteredVideos.findIndex(item => item.index === active);
  const resetFilters = () => {
    setQuery('');
    setThemeFilter('all');
    setSubtitleFilter('all');
    setDurationFilter('all');
  };
  const updateCommentCount = useCallback(
    (total: number) => {
      if (!currentId) return;
      setCommentCounts(previous => (previous[currentId] === total ? previous : { ...previous, [currentId]: total }));
    },
    [currentId],
  );
  // A card names its comments only once there are some: "0 comments" reads as an empty site.
  const countLabel = (video: VideoWithCommentCount) => {
    const count = commentCounts[video.id] ?? video.comment_count;
    return count > 0 ? commentCountLabel(count, language) : null;
  };
  const videoCount = pick(
    language,
    `${videos.length} ${videos.length === 1 ? 'videoclip' : 'videoclipuri'}`,
    `${videos.length} ${videos.length === 1 ? 'video' : 'videos'}`,
    `${videos.length} ${videos.length === 1 ? 'vidéo' : 'vidéos'}`,
    `${videos.length} ${videos.length === 1 ? 'Video' : 'Videos'}`,
    `${videos.length} ${videos.length === 1 ? 'vídeo' : 'vídeos'}`,
    `${videos.length} video`,
  );
  function changeLanguage(value: SiteLanguage) {
    setLanguage(value);
    rememberSiteLanguage(value);
    router.refresh();
  }
  function navigate(delta: number) {
    const position = currentVisibleIndex < 0 ? 0 : currentVisibleIndex;
    const next = filteredVideos[Math.max(0, Math.min(filteredVideos.length - 1, position + delta))];
    if (next) setActive(next.index);
    if (reader.current) reader.current.scrollTop = 0;
    requestAnimationFrame(() => title.current?.focus());
  }
  return (
    <>
      <a className="skip-link" href="#main">
        {pick(
          language,
          'Mergi la videouri',
          'Skip to videos',
          'Aller aux vidéos',
          'Zu den Videos springen',
          'Ir a los vídeos',
          'Vai ai video',
        )}
      </a>
      <SiteHeader language={language} onLanguageChange={changeLanguage} videoPage />
      <main id="main" className="video-main shell" lang={language}>
        <div className="section-heading">
          <div>
            <p className="eyebrow">
              {pick(
                language,
                'Povești în mișcare',
                'Stories in motion',
                'Histoires en mouvement',
                'Geschichten in Bewegung',
                'Historias en movimiento',
                'Storie in movimento',
              )}
            </p>
            <h1>
              {pick(language, 'Video', 'Video', 'Vidéos', 'Videos', 'Vídeos', 'Video')}
              <span className="section-count-badge">{videoCount}</span>
            </h1>
          </div>
          <p>
            {pick(
              language,
              'Un răgaz pentru imagini și cuvinte.',
              'A moment for images and words.',
              'Un moment pour les images et les mots.',
              'Ein Moment für Bilder und Worte.',
              'Un momento para las imágenes y las palabras.',
              'Un momento per le immagini e le parole.',
            )}
          </p>
        </div>
        {!failed && videos.length > 0 && (
          <section
            className="video-filters"
            aria-label={pick(
              language,
              'Filtre video',
              'Video filters',
              'Filtres vidéo',
              'Videofilter',
              'Filtros de vídeo',
              'Filtri video',
            )}
          >
            <label>
              <span>
                {pick(
                  language,
                  'Titlu, autor sau text',
                  'Title, author or text',
                  'Titre, auteur ou texte',
                  'Titel, Autor oder Text',
                  'Título, autor o texto',
                  'Titolo, autore o testo',
                )}
              </span>
              <input
                type="search"
                value={query}
                onChange={event => setQuery(event.target.value)}
                placeholder={pick(
                  language,
                  'Caută în catalog…',
                  'Search the catalog…',
                  'Rechercher dans le catalogue…',
                  'Im Katalog suchen…',
                  'Buscar en el catálogo…',
                  'Cerca nel catalogo…',
                )}
              />
            </label>
            <label>
              <span>{pick(language, 'Temă', 'Theme', 'Thème', 'Thema', 'Tema', 'Tema')}</span>
              <select value={themeFilter} onChange={event => setThemeFilter(event.target.value)}>
                <option value="all">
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
                {availableThemes.map(theme => (
                  <option key={theme} value={theme}>
                    {videoThemeLabel(theme, language)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>
                {pick(
                  language,
                  'Limba subtitrării',
                  'Subtitle language',
                  'Langue des sous-titres',
                  'Untertitelsprache',
                  'Idioma de los subtítulos',
                  'Lingua dei sottotitoli',
                )}
              </span>
              <select value={subtitleFilter} onChange={event => setSubtitleFilter(event.target.value)}>
                <option value="all">
                  {pick(
                    language,
                    'Toate limbile',
                    'All languages',
                    'Toutes les langues',
                    'Alle Sprachen',
                    'Todos los idiomas',
                    'Tutte le lingue',
                  )}
                </option>
                <option value="none">
                  {pick(
                    language,
                    'Fără subtitrare',
                    'No subtitles',
                    'Sans sous-titres',
                    'Ohne Untertitel',
                    'Sin subtítulos',
                    'Senza sottotitoli',
                  )}
                </option>
                {availableSubtitleLanguages.map(code => (
                  <option key={code} value={code}>
                    {new Intl.DisplayNames([language], { type: 'language' }).of(code) || code}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>{pick(language, 'Durată', 'Duration', 'Durée', 'Dauer', 'Duración', 'Durata')}</span>
              <select value={durationFilter} onChange={event => setDurationFilter(event.target.value)}>
                <option value="all">
                  {pick(
                    language,
                    'Orice durată',
                    'Any duration',
                    'Toutes les durées',
                    'Jede Dauer',
                    'Cualquier duración',
                    'Qualsiasi durata',
                  )}
                </option>
                <option value="short">
                  {pick(
                    language,
                    'Sub 2 minute',
                    'Under 2 minutes',
                    'Moins de 2 minutes',
                    'Unter 2 Minuten',
                    'Menos de 2 minutos',
                    'Meno di 2 minuti',
                  )}
                </option>
                <option value="medium">
                  {pick(
                    language,
                    '2–4 minute',
                    '2–4 minutes',
                    '2–4 minutes',
                    '2–4 Minuten',
                    '2–4 minutos',
                    '2–4 minuti',
                  )}
                </option>
                <option value="long">
                  {pick(
                    language,
                    'Peste 4 minute',
                    'Over 4 minutes',
                    'Plus de 4 minutes',
                    'Über 4 Minuten',
                    'Más de 4 minutos',
                    'Più di 4 minuti',
                  )}
                </option>
              </select>
            </label>
            {filtersActive && (
              <button type="button" className="video-filter-reset" onClick={resetFilters}>
                {pick(
                  language,
                  'Șterge filtrele',
                  'Clear filters',
                  'Effacer les filtres',
                  'Filter löschen',
                  'Borrar filtros',
                  'Azzera filtri',
                )}
              </button>
            )}
            <p className="video-filter-results" role="status" aria-live="polite">
              {pick(
                language,
                `${filteredVideos.length} din ${videos.length} videoclipuri`,
                `${filteredVideos.length} of ${videos.length} videos`,
                `${filteredVideos.length} sur ${videos.length} vidéos`,
                `${filteredVideos.length} von ${videos.length} Videos`,
                `${filteredVideos.length} de ${videos.length} vídeos`,
                `${filteredVideos.length} di ${videos.length} video`,
              )}
            </p>
          </section>
        )}
        {failed ? (
          <div className="collection-empty" role="alert">
            <p>
              {pick(
                language,
                'Videourile nu pot fi încărcate momentan.',
                'Videos could not be loaded right now.',
                'Les vidéos n’ont pas pu être chargées pour le moment.',
                'Die Videos konnten gerade nicht geladen werden.',
                'Ahora mismo no se pudieron cargar los vídeos.',
                'Al momento non è stato possibile caricare i video.',
              )}
            </p>
            <a className="secondary-button" href={withSiteLanguage('/video', language)}>
              {copy.retry}
            </a>
          </div>
        ) : filteredVideos.length ? (
          <>
            <div className="poem-grid video-grid">
              {visibleVideos.map(({ video, index }, displayIndex) => (
                <div key={video.id} className="collection-item">
                  <button
                    className="poem-card video-card"
                    onClick={event => {
                      trigger.current = event.currentTarget;
                      setActive(index);
                    }}
                    aria-label={`${pick(language, 'Redă', 'Play', 'Lire', 'Abspielen', 'Reproducir', 'Riproduci')}: ${video.title}${countLabel(video) ? ` · ${countLabel(video)}` : ''}`}
                  >
                    <VideoCover
                      key={video.file_id}
                      fileId={video.file_id}
                      title={video.title}
                      theme={video.themes[0] ? videoThemeLabel(video.themes[0], language) : ''}
                    />
                    <span className="card-meta">
                      <span>{String(displayIndex + 1).padStart(2, '0')}</span>
                      <span>{clockTime(video.duration || 0)}</span>
                    </span>
                    <VideoLanguageBadges video={video} language={language} hasSubtitles={video.has_subtitles > 0} />
                    {video.themes.length > 0 && (
                      <span className="video-theme-tags">
                        <span className="sr-only">
                          {pick(language, 'Teme:', 'Themes:', 'Thèmes :', 'Themen:', 'Temas:', 'Temi:')}
                        </span>
                        {video.themes.map(theme => (
                          <span key={theme}>{videoThemeLabel(theme, language)}</span>
                        ))}
                      </span>
                    )}
                    <h2 lang={video.content_language}>{video.title}</h2>
                    <p lang={catalogSummary(video, language) ? language : video.content_language}>
                      {catalogSummary(video, language) ||
                        video.description ||
                        pick(
                          language,
                          'Deschide pentru a viziona.',
                          'Open to watch.',
                          'Ouvrir pour regarder.',
                          'Zum Ansehen öffnen.',
                          'Abrir para ver.',
                          'Apri per guardare.',
                        )}
                    </p>
                    <span className="card-bottom">
                      <span>
                        {video.author || 'Poetio'}
                        {countLabel(video) && <span className="card-comment-count">{countLabel(video)}</span>}
                      </span>
                      <span aria-hidden="true">↗</span>
                    </span>
                  </button>
                  <a className="content-page-link" href={withSiteLanguage(contentPath('video', video.id), language)}>
                    {pick(
                      language,
                      'Pagina videoului ↗',
                      'Video page ↗',
                      'Page de la vidéo ↗',
                      'Videoseite ↗',
                      'Página del vídeo ↗',
                      'Pagina del video ↗',
                    )}
                  </a>
                </div>
              ))}
            </div>
            {filteredVideos.length > visibleCount && (
              <button
                type="button"
                className="video-load-more secondary-button"
                onClick={() => setVisibleState({ filterKey, count: visibleCount + 6 })}
              >
                {pick(
                  language,
                  `Arată încă ${Math.min(6, filteredVideos.length - visibleCount)} videoclipuri`,
                  `Show ${Math.min(6, filteredVideos.length - visibleCount)} more videos`,
                  `Afficher ${Math.min(6, filteredVideos.length - visibleCount)} vidéos supplémentaires`,
                  `${Math.min(6, filteredVideos.length - visibleCount)} weitere Videos anzeigen`,
                  `Mostrar ${Math.min(6, filteredVideos.length - visibleCount)} vídeos más`,
                  `Mostra altri ${Math.min(6, filteredVideos.length - visibleCount)} video`,
                )}
              </button>
            )}
          </>
        ) : videos.length > 0 ? (
          <div className="collection-empty">
            <p>
              {pick(
                language,
                'Niciun video nu corespunde căutării sau filtrelor.',
                'No videos match this search or these filters.',
                'Aucune vidéo ne correspond à la recherche ou aux filtres.',
                'Keine Videos passen zu Suche oder Filtern.',
                'Ningún vídeo coincide con la búsqueda o los filtros.',
                'Nessun video corrisponde alla ricerca o ai filtri.',
              )}
            </p>
            <button type="button" className="secondary-button" onClick={resetFilters}>
              {pick(
                language,
                'Șterge filtrele',
                'Clear filters',
                'Effacer les filtres',
                'Filter löschen',
                'Borrar filtros',
                'Azzera filtri',
              )}
            </button>
          </div>
        ) : (
          <div className="collection-empty">
            <p>
              {pick(
                language,
                'Primul video va apărea aici în curând.',
                'The first video will appear here soon.',
                'La première vidéo apparaîtra bientôt ici.',
                'Das erste Video erscheint bald hier.',
                'El primer vídeo aparecerá pronto aquí.',
                'Il primo video apparirà presto qui.',
              )}
            </p>
            {canAdmin && (
              <a className="primary-button" href="/admin/video">
                {pick(
                  language,
                  'Adaugă primul video',
                  'Add the first video',
                  'Ajouter la première vidéo',
                  'Das erste Video hinzufügen',
                  'Añadir el primer vídeo',
                  'Aggiungi il primo video',
                )}
              </a>
            )}
          </div>
        )}
      </main>
      <footer className="site-footer shell">
        <a href={withSiteLanguage('/', language)} className="wordmark">
          Poetio<span aria-hidden="true">✳</span>
        </a>
        <p>
          {copy.footer} · <LegalLinks language={language} />
        </p>
        <a href="#" className="back-top">
          {copy.back} ↑
        </a>
      </footer>
      <Dialog
        open={active !== null}
        onOpenChange={value => {
          if (!value) setActive(null);
        }}
      >
        <DialogContent
          ref={reader}
          className="poetry-reader video-reader"
          showCloseButton={false}
          onOpenAutoFocus={event => {
            event.preventDefault();
            title.current?.focus();
          }}
          onCloseAutoFocus={event => {
            event.preventDefault();
            trigger.current?.focus();
          }}
        >
          {current && (
            <>
              <div className="reader-top">
                <span className="reader-brand">
                  Poetio<span aria-hidden="true">✳</span>
                </span>
                <DialogClose
                  className="reader-close"
                  aria-label={pick(
                    language,
                    'Închide videoul',
                    'Close video',
                    'Fermer la vidéo',
                    'Video schließen',
                    'Cerrar el vídeo',
                    'Chiudi il video',
                  )}
                >
                  ×
                </DialogClose>
              </div>
              <article className="video-article">
                <DialogTitle ref={title} tabIndex={-1} className="reader-title" lang={current.content_language}>
                  {current.title}
                </DialogTitle>
                {current.author && <p className="reader-author">{current.author}</p>}
                <VideoLanguageBadges video={current} language={language} hasSubtitles={current.has_subtitles > 0} />
                <VideoPlayer
                  key={`${current.id}:${current.file_id}`}
                  src={`/api/video-files/${current.file_id}`}
                  subtitleSrc={current.has_subtitles ? `/api/videos/${current.id}/subtitles` : undefined}
                  subtitleLanguage={current.subtitle_language}
                  poster={videoPosterPath(current.file_id)}
                  title={current.title}
                  language={language}
                  audioLanguage={current.audio_language}
                />
                <div className="reader-navigation">
                  <button disabled={currentVisibleIndex <= 0} onClick={() => navigate(-1)}>
                    {copy.previous}
                  </button>
                  <span aria-live="polite">
                    {(currentVisibleIndex < 0 ? 0 : currentVisibleIndex) + 1} / {filteredVideos.length}
                  </span>
                  <button
                    disabled={currentVisibleIndex < 0 || currentVisibleIndex === filteredVideos.length - 1}
                    onClick={() => navigate(1)}
                  >
                    {pick(
                      language,
                      'Următorul →',
                      'Next video →',
                      'Vidéo suivante →',
                      'Nächstes Video →',
                      'Vídeo siguiente →',
                      'Video successivo →',
                    )}
                  </button>
                </div>
                <DialogDescription
                  className="video-description"
                  lang={catalogSummary(current, language) ? language : current.content_language}
                >
                  {catalogSummary(current, language) ||
                    current.description ||
                    pick(
                      language,
                      'Video din colecția Poetio.',
                      'A video from the Poetio collection.',
                      'Une vidéo de la collection Poetio.',
                      'Ein Video aus der Poetio-Sammlung.',
                      'Un vídeo de la colección Poetio.',
                      'Un video della collezione Poetio.',
                    )}
                </DialogDescription>
                {current.themes.length > 0 && (
                  <p className="video-detail-themes">
                    <strong>{pick(language, 'Teme', 'Themes', 'Thèmes', 'Themen', 'Temas', 'Temi')}:</strong>{' '}
                    {current.themes.map(theme => videoThemeLabel(theme, language)).join(' · ')}
                  </p>
                )}
              </article>
              <a className="content-page-link" href={withSiteLanguage(contentPath('video', current.id), language)}>
                {pick(
                  language,
                  'Deschide pagina videoului ↗',
                  'Open video page ↗',
                  'Ouvrir la page de la vidéo ↗',
                  'Videoseite öffnen ↗',
                  'Abrir la página del vídeo ↗',
                  'Apri la pagina del video ↗',
                )}
              </a>
              <ReaderComments
                key={current.id}
                endpoint={`/api/videos/${current.id}/comments`}
                language={language}
                onCountChange={updateCommentCount}
                intro={pick(
                  language,
                  'Ce ți-a transmis acest video? Lasă câteva gânduri.',
                  'What did this video bring to mind? Share a few thoughts.',
                  'Qu’est-ce que cette vidéo vous a évoqué\u00a0? Partagez quelques pensées.',
                  'Woran hat Sie dieses Video erinnert? Teilen Sie ein paar Gedanken.',
                  '¿Qué te ha evocado este vídeo? Comparte algunas ideas.',
                  'Che cosa ti ha suscitato questo video? Condividi qualche pensiero.',
                )}
              />
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
