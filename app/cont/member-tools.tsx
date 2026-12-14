import { useEffect, useState } from 'react';
import type { readerCopy } from './copy';
import type { Library } from '@/db/membership';

type Copy = ReturnType<typeof readerCopy>;
export async function accountRequest(action: string, reference: string, fields: Record<string, unknown> = {}) {
  const res = await fetch('/api/account', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, reference, ...fields }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}
export function EmailCheck({ t, id, refresh }: { t: Copy; id: string; refresh: () => void }) {
  const [msg, message] = useState(''),
    [busy, wait] = useState(false);
  async function send(action: string, code?: FormDataEntryValue | null) {
    wait(true);
    try {
      await accountRequest(action, id, { code });
      if (action === 'verify') refresh();
      else message(t.sent);
    } catch (e) {
      message(e instanceof Error && e.message === 'credentials' ? t.invalidCode : t.errors.offline);
    } finally {
      wait(false);
    }
  }
  return (
    <form
      className="member-check"
      method="post"
      onSubmit={e => {
        e.preventDefault();
        void send('verify', new FormData(e.currentTarget).get('otp'));
      }}
    >
      <p>{t.verifyHint}</p>
      <label className="account-field">
        {t.code}
        <input name="otp" autoComplete="one-time-code" maxLength={10} required />
      </label>
      <button className="primary-button" disabled={busy}>
        {t.verify}
      </button>
      <button type="button" className="secondary-button" disabled={busy} onClick={() => void send('resend')}>
        {t.resend}
      </button>
      <small role="status">{msg}</small>
    </form>
  );
}
export function MemberTools({ t, id }: { t: Copy; id: string }) {
  const [data, setData] = useState<Library>();
  const [work, setWork] = useState<{ title: string; body: string }>();
  const [list, setList] = useState('');
  const [error, setError] = useState(false);
  const [selected, select] = useState<number>();
  const [playing, play] = useState(false);
  useEffect(() => {
    let alive = true;
    void accountRequest('library', id)
      .then(v => {
        if (alive) setData(v);
      })
      .catch(() => {
        if (alive) setError(true);
      });
    return () => {
      alive = false;
    };
  }, [id]);
  async function act(action: string, fields: Record<string, unknown>) {
    try {
      setError(false);
      const result = await accountRequest(action, id, fields);
      if (action === 'read') setWork({ title: String(fields.title), body: result.body });
      else setData(result);
    } catch {
      setError(true);
    }
  }
  const tracks = data?.tracks || [];
  const saved = (data?.saved || []).filter(s => tracks.some(t => t.audio === s.audio));
  const current = saved.find(s => s.seq === selected);
  const next = current && saved.find(s => s.list === current.list && s.seq > current.seq);
  return (
    <section className="member-space">
      <h2>{t.library}</h2>
      {data && !data.works.length && <p>{t.empty}</p>}
      {data?.works.map(w => (
        <button
          type="button"
          key={w.id}
          className="secondary-button"
          onClick={() => void act('read', { id: w.id, title: w.title })}
        >
          {w.title} · {w.author}
        </button>
      ))}
      {work && (
        <article>
          <h3>{work.title}</h3>
          <div style={{ whiteSpace: 'pre-wrap' }}>{work.body}</div>
          <button className="secondary-button" type="button" onClick={() => setWork(undefined)}>
            {t.account}
          </button>
        </article>
      )}
      <h2>{t.lists}</h2>
      {tracks.length ? (
        <form
          method="post"
          onSubmit={e => {
            e.preventDefault();
            void act('add', Object.fromEntries(new FormData(e.currentTarget)));
          }}
        >
          <label className="account-field">
            {t.list}
            <input
              required
              maxLength={50}
              name="list"
              list="mylists"
              value={list}
              onChange={e => setList(e.target.value)}
            />
          </label>
          <datalist id="mylists">
            {[...new Set(saved.map(s => s.list))].map(l => (
              <option key={l} value={l} />
            ))}
          </datalist>
          <select name="audio" aria-label="Audio">
            {tracks.map(track => (
              <option key={track.lang + track.audio + track.title} value={track.audio}>
                {track.title} · {track.lang.toUpperCase()}
              </option>
            ))}
          </select>
          <button className="secondary-button">{t.add}</button>
        </form>
      ) : (
        <p>0 audio</p>
      )}
      {current && (
        <audio
          key={selected}
          controls
          autoPlay={playing}
          src={'/api/audio/' + current.audio}
          onEnded={() => {
            if (next) select(next.seq);
          }}
        />
      )}
      {saved.map((s, i) => (
        <div key={s.seq}>
          {s.list !== saved[i - 1]?.list && <h3>{s.list}</h3>}
          <button
            type="button"
            className="secondary-button"
            aria-pressed={selected === s.seq}
            onClick={() => {
              select(s.seq);
              play(true);
            }}
          >
            ▶ {tracks.find(t => t.audio === s.audio)?.title}
          </button>
          <button type="button" onClick={() => void act('remove', { seq: s.seq })}>
            {t.remove}
          </button>
        </div>
      ))}
      {error && <p role="alert">{t.errors.offline}</p>}
    </section>
  );
}
