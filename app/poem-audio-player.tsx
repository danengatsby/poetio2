'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { trackReading } from './visit-tracker';
import { Pause, Play } from 'lucide-react';
import type { SiteLanguage } from '@/lib/poem-types';
import { clockTime } from '@/lib/discovery';
import { pick } from '@/lib/site-language';
import './poem-audio-player.css';

export default function PoemAudioPlayer({
  audioId,
  src,
  title,
  language,
  recording,
  showStatus = false,
  compactControl = false,
  queueId,
  startPlaying,
  onResume,
  onEnded,
}: {
  audioId: string | null;
  src?: string;
  title: string;
  /** The site language, for the labels. */
  language: SiteLanguage;
  /** Language of the selected recording, including an original-language fallback. */
  recording: SiteLanguage;
  showStatus?: boolean;
  compactControl?: boolean;
  queueId?: string;
  startPlaying?: boolean;
  onResume?: () => void;
  onEnded?: () => void;
}) {
  const id = useId();
  const element = useRef<HTMLAudioElement>(null);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const [time, setTime] = useState('');
  const [blocked, setBlocked] = useState(false);
  const counted = useRef<string>(undefined);
  const [playing, setPlaying] = useState(false);
  const source = src || (audioId ? `/api/audio/${audioId}` : undefined);
  const recordingName = new Intl.DisplayNames([language], { type: 'language' }).of(recording);
  const playLabel = `${pick(language, 'Ascultă: ', 'Listen to: ', 'Écouter\u00a0: ', 'Anhören: ', 'Escuchar: ', 'Ascolta: ')}${title}${recording !== language ? ` (${recordingName})` : ''}`;
  useEffect(() => {
    const audio = element.current;
    if (audio && source) audio.src = source;
    const stop = () => audio?.pause();
    window.addEventListener('pagehide', stop);
    return () => {
      window.removeEventListener('pagehide', stop);
      audio?.pause();
      audio?.removeAttribute('src');
      audio?.load();
    };
  }, [source]);
  useEffect(() => {
    const audio = element.current;
    if (!audio || !queueId || !source) return;
    let resume = false;
    try {
      const data = JSON.parse(sessionStorage.getItem('poetio:queue') || 'null');
      sessionStorage.removeItem('poetio:queue');
      resume = data?.id === queueId && Date.now() - data.at < 15000;
    } catch {}
    if (resume) onResume?.();
    if (resume || startPlaying)
      void audio.play().catch(() => {
        if (!audio.error) setBlocked(true);
      });
    // Only a newly mounted recording may resume a user-initiated playlist.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queueId, source, startPlaying]);
  return (
    <section data-playing={playing} className="poem-audio-player" aria-label={`Audio: ${title}`}>
      <audio
        ref={element}
        controls
        preload="metadata"
        src={source}
        aria-label={playLabel}
        aria-disabled={!source || undefined}
        aria-describedby={!source || failed ? `${id}-status` : undefined}
        onPlay={compactControl ? () => setPlaying(true) : undefined}
        onPlaying={() => {
          setBlocked(false);
          if (queueId && counted.current !== source) {
            counted.current = source;
            trackReading('play', queueId, recording);
          }
        }}
        onPause={compactControl ? () => setPlaying(false) : undefined}
        onEnded={onEnded}
        onDurationChange={e => setTime(clockTime(e.currentTarget.duration))}
        onLoadedMetadata={() => {
          setFailed(false);
          setReady(true);
        }}
        onError={() => {
          if (source) setFailed(true);
        }}
      />
      {compactControl && source && (
        <button
          type="button"
          className="poem-audio-toggle"
          aria-label={
            playing ? `${pick(language, 'Pauză', 'Pause', 'Pause', 'Pause', 'Pausa', 'Pausa')} · ${title}` : playLabel
          }
          onClick={() => {
            const audio = element.current;
            if (!audio) return;
            if (!audio.paused) audio.pause();
            else
              void audio.play().catch((error: Error) => {
                if (error.name !== 'AbortError') setFailed(true);
              });
          }}
        >
          {playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
          <span className="audio-action-text">
            {playing
              ? pick(language, 'Pauză', 'Pause', 'Pause', 'Pause', 'Pausa', 'Pausa')
              : pick(language, 'Ascultă', 'Listen', 'Écouter', 'Anhören', 'Escuchar', 'Ascolta')}
            {time && ' · ' + time}
          </span>
        </button>
      )}
      {blocked && !failed && (
        <small role="status">
          {pick(
            language,
            'Apasă redare pentru a continua',
            'Press play to continue',
            'Appuyez sur lecture',
            'Wiedergabe drücken',
            'Pulsa reproducir',
            'Premi play',
          )}
        </small>
      )}
      {compactControl && <small className="recording-length">{time}</small>}
      {showStatus && source && !failed && (
        <p role="status">
          {ready
            ? pick(
                language,
                'Audio încărcat. Ascultă pentru a verifica înregistrarea.',
                'Audio loaded. Play it to check the recording.',
                'Audio chargé. Écoutez-le pour vérifier l’enregistrement.',
                'Audio geladen. Spielen Sie es ab, um die Aufnahme zu prüfen.',
                'Audio cargado. Reprodúcelo para comprobar la grabación.',
                'Audio caricato. Riproducilo per controllare la registrazione.',
              )
            : pick(
                language,
                'Se verifică încărcarea audio…',
                'Loading audio…',
                'Chargement de l’audio…',
                'Audio wird geladen…',
                'Cargando el audio…',
                'Caricamento dell’audio…',
              )}
        </p>
      )}
      {!source && (
        <p id={`${id}-status`} className="poem-audio-status">
          {pick(
            language,
            `Înregistrare indisponibilă (${recordingName}).`,
            `Recording unavailable (${recordingName}).`,
            `Enregistrement indisponible (${recordingName}).`,
            `Aufnahme nicht verfügbar (${recordingName}).`,
            `Grabación no disponible (${recordingName}).`,
            `Registrazione non disponibile (${recordingName}).`,
          )}
        </p>
      )}
      {source && failed && (
        <p id={`${id}-status`} className="poem-audio-status" role="alert">
          {pick(
            language,
            'Înregistrarea nu poate fi redată. Reîncearcă sau descarcă fișierul.',
            'This recording cannot be played. Try again or download the file.',
            'Cet enregistrement ne peut pas être lu. Réessayez ou téléchargez le fichier.',
            'Diese Aufnahme kann nicht abgespielt werden. Versuchen Sie es erneut oder laden Sie die Datei herunter.',
            'Esta grabación no se puede reproducir. Inténtalo de nuevo o descarga el archivo.',
            'Questa registrazione non può essere riprodotta. Riprova o scarica il file.',
          )}{' '}
          <a href={source} download>
            {pick(
              language,
              'Descarcă audio',
              'Download audio',
              'Télécharger l’audio',
              'Audio herunterladen',
              'Descargar el audio',
              'Scarica l’audio',
            )}
          </a>
        </p>
      )}
    </section>
  );
}
