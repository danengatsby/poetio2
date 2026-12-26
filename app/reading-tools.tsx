'use client';
import { useRef, useState, useSyncExternalStore } from 'react';
import { sendAccount, useReader } from './reader-account';
import { Bookmark, Share2, ImageDown } from 'lucide-react';
import type { SiteLanguage } from '@/lib/poem-types';
import { pick, withSiteLanguage } from '@/lib/site-language';
import { textMatch } from '@/lib/book-text';
import './reading-tools.css';
import { guestFavoritesKey as key } from './local-favorites';
function snapshot() {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function subscribe(notify: () => void) {
  window.addEventListener('storage', notify);
  window.addEventListener(key, notify);
  return () => {
    window.removeEventListener('storage', notify);
    window.removeEventListener(key, notify);
  };
}
export function useFavorites() {
  const { reader } = useReader();
  const raw = useSyncExternalStore(subscribe, snapshot, () => null);
  try {
    if (reader) return reader.favorites;
    const items = JSON.parse(raw || '[]');
    if (Array.isArray(items)) return items.filter((id): id is string => typeof id === 'string');
  } catch {}
  return [] as string[];
}

export function Verses({ text, query = '' }: { text: string; query?: string }) {
  const match = query ? textMatch(text, query) : null;
  if (!match) return text;
  return (
    <>
      {text.slice(0, match.start)}
      <mark id="verse-match">{text.slice(match.start, match.end)}</mark>
      {text.slice(match.end)}
    </>
  );
}

type Excerpt = { id: string; title: string; author: string; content: string; path: string };
function exportQuote(poem: Excerpt, quote: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1080;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = '#132545';
  ctx.fillRect(0, 0, 1080, 1080);
  ctx.fillStyle = '#c2d2ff';
  ctx.font = '38px Georgia';
  ctx.fillText('Poetio  ✳', 86, 110);
  let size = 66,
    lines: string[] = [];
  do {
    ctx.font = size + 'px Georgia';
    lines = [];
    for (const verse of quote.split('\n')) {
      let line = '';
      for (const word of verse.split(/\s+/)) {
        if (line && ctx.measureText(line + ' ' + word).width > 900) {
          lines.push(line);
          line = '';
        }
        line += (line ? ' ' : '') + word;
      }
      lines.push(line);
    }
    if (lines.length * size * 1.35 < 655 || size <= 28) break;
    size -= 2;
  } while (true);
  ctx.fillStyle = '#fffaf0';
  lines.forEach((line, i) => ctx.fillText(line, 86, 515 + (i - (lines.length - 1) / 2) * size * 1.35, 906));
  ctx.fillStyle = '#c2d2ff';
  ctx.font = '34px Georgia';
  ctx.fillText(poem.author, 86, 920, 906);
  ctx.font = '28px Arial';
  ctx.fillText(poem.title + '  ·  poetio.cloud', 86, 980, 906);
  const a = document.createElement('a');
  a.download = 'poetio.png';
  a.href = canvas.toDataURL();
  a.click();
}
export function FavoriteButton({ poemId, language: l }: { poemId: string; language: SiteLanguage }) {
  const favorites = useFavorites(),
    saved = favorites.includes(poemId);
  const { reader, update } = useReader();
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  async function toggle() {
    if (reader) {
      if (saving) return;
      setSaving(true);
      try {
        const result = await sendAccount('favorite', { email: reader.email, poem: poemId, saved: !saved });
        update(result.reader);
        setMessage('');
      } catch {
        setMessage(
          pick(
            l,
            'Favorita nu s-a salvat. Verifică sesiunea.',
            'Could not save. Check your session.',
            'Échec. Vérifiez votre session.',
            'Sitzung prüfen und erneut versuchen.',
            'No se guardó. Comprueba tu sesión.',
            'Salvataggio non riuscito. Controlla la sessione.',
          ),
        );
      } finally {
        setSaving(false);
      }
      return;
    }
    try {
      localStorage.setItem(key, JSON.stringify(saved ? favorites.filter(id => id !== poemId) : [poemId, ...favorites]));
      window.dispatchEvent(new Event(key));
      setMessage('');
    } catch {
      setMessage(
        pick(
          l,
          'Stocare blocată',
          'Storage blocked',
          'Stockage bloqué',
          'Speicher blockiert',
          'Almacenamiento bloqueado',
          'Archiviazione bloccata',
        ),
      );
    }
  }
  return (
    <>
      <button type="button" onClick={toggle} disabled={saving} aria-pressed={saved}>
        <Bookmark size={16} fill={saved ? 'currentColor' : 'none'} />
        {saved
          ? pick(l, 'Salvat', 'Saved', 'Enregistré', 'Gespeichert', 'Guardado', 'Salvato')
          : pick(l, 'Salvează', 'Save', 'Enregistrer', 'Speichern', 'Guardar', 'Salva')}
      </button>
      {message && <span role="status">{message}</span>}
    </>
  );
}

export default function ReadingTools({
  poem,
  language: l,
  share = true,
}: {
  poem: Excerpt;
  language: SiteLanguage;
  share?: boolean;
}) {
  const [message, setMessage] = useState('');
  const [quote, setQuote] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const imageLabel = pick(
    l,
    'Versuri în imagine',
    'Quote image',
    'Citation en image',
    'Versbild',
    'Versos en imagen',
    'Versi in immagine',
  );
  async function publish() {
    const url = new URL(withSiteLanguage(poem.path, l), location.origin).href;
    try {
      if (navigator.share) {
        await navigator.share({ title: poem.title, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setMessage(pick(l, 'Link copiat', 'Link copied', 'Lien copié', 'Link kopiert', 'Enlace copiado', 'Link copiato'));
    } catch (error) {
      if ((error as Error).name !== 'AbortError') setMessage(url);
    }
  }
  const valid =
    quote.trim() &&
    poem.content.includes(quote.trim()) &&
    quote.trim().length <= 240 &&
    quote.trim().split('\n').length <= 8;
  return (
    <div className="reading-tools">
      <FavoriteButton poemId={poem.id} language={l} />
      {share && (
        <button type="button" onClick={publish}>
          <Share2 size={16} />
          {pick(l, 'Distribuie', 'Share', 'Partager', 'Teilen', 'Compartir', 'Condividi')}
        </button>
      )}
      <button
        type="button"
        onClick={() => {
          const selection = window.getSelection()?.toString().trim();
          setQuote(
            selection && poem.content.includes(selection)
              ? selection
              : poem.content.trim().split('\n').slice(0, 2).join('\n').slice(0, 240),
          );
          dialog.current?.showModal();
        }}
      >
        <ImageDown size={16} />
        {imageLabel}
      </button>
      {message && <span role="status">{message}</span>}
      <dialog ref={dialog} className="reader-dialog" aria-label={imageLabel}>
        <div className="dialog-top">
          {imageLabel}
          <button
            type="button"
            aria-label={pick(l, 'Închide', 'Close', 'Fermer', 'Schließen', 'Cerrar', 'Chiudi')}
            onClick={() => dialog.current?.close()}
          >
            ×
          </button>
        </div>
        <label>
          {pick(
            l,
            'Selectează din poem cel mult 8 versuri și 240 de caractere.',
            'Choose up to 8 lines and 240 characters from the poem.',
            'Choisis au plus 8 vers et 240 caractères du poème.',
            'Bis zu 8 Zeilen und 240 Zeichen aus dem Gedicht wählen.',
            'Elige hasta 8 versos y 240 caracteres del poema.',
            'Scegli fino a 8 versi e 240 caratteri della poesia.',
          )}
          <textarea
            readOnly
            value={poem.content}
            rows={7}
            onSelect={e => {
              const el = e.currentTarget;
              if (el.selectionStart !== el.selectionEnd) setQuote(el.value.slice(el.selectionStart, el.selectionEnd));
            }}
          />
        </label>
        <blockquote>{quote}</blockquote>
        <button type="button" disabled={!valid} onClick={() => exportQuote(poem, quote.trim())}>
          {pick(l, 'Descarcă', 'Download', 'Télécharger', 'Herunterladen', 'Descargar', 'Scarica')} PNG
        </button>
      </dialog>
    </div>
  );
}
