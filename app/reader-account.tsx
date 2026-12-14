'use client';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Reader, AccountAction } from '@/lib/reader';

const channelName = 'poetio-reader-changed';
// One shared channel per tab. A channel never receives its own messages.
let channel: BroadcastChannel | null = null;
const State = createContext<{ reader: Reader | null; update: (reader: Reader | null) => void }>({
  reader: null,
  update: () => {},
});
export function useReader() {
  return useContext(State);
}
export function ReaderProvider({ initial, children }: { initial: Reader | null; children: ReactNode }) {
  const [reader, update] = useState(initial);
  useEffect(() => {
    const refresh = async (event?: MessageEvent) => {
      if ((location.pathname === '/cont' || location.pathname === '/cont/plata') && event?.data !== 'favorite') {
        location.reload();
        return;
      }
      try {
        const res = await fetch('/api/account', { cache: 'no-store' });
        if (res.ok) update((await res.json()).reader);
      } catch {
        /* The next document request rechecks the cookie. */
      }
    };
    const reload = (event: PageTransitionEvent) => {
      if (event.persisted) void refresh();
    };
    window.addEventListener('pageshow', reload);
    channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(channelName) : null;
    if (channel) channel.onmessage = refresh;
    return () => {
      window.removeEventListener('pageshow', reload);
      channel?.close();
      channel = null;
    };
  }, []);
  return <State.Provider value={{ reader, update }}>{children}</State.Provider>;
}

export async function sendAccount(action: AccountAction, fields: Record<string, unknown>) {
  const response = await fetch('/api/account', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    cache: 'no-store',
    body: JSON.stringify({ ...fields, action }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'offline');
  channel?.postMessage(action);
  return result as { reader: Reader | null; recovery?: string };
}
