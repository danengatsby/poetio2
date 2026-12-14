import { registrationFee } from '@/lib/reader';
import type { readerCopy } from './copy';
import { ExternalLink } from 'lucide-react';

export default function PaymentOptions({
  t,
  url,
  onFree,
  signedIn,
  onRegister,
}: {
  t: ReturnType<typeof readerCopy>;
  url: string;
  onFree: () => void;
  signedIn: boolean;
  onRegister: () => void;
}) {
  return (
    <>
      <p>{signedIn ? t.active : t.preview}</p>
      <div className="registration-options">
        <section>
          <h2>{t.free}</h2>
          <strong>0 RON</strong>
          {signedIn && (
            <button type="button" className="primary-button" onClick={onFree}>
              {t.proceed}
            </button>
          )}
        </section>
        <section>
          <h2>{t.fee}</h2>
          <strong>{registrationFee}</strong>
          <small>{t.once}</small>
          {!url ? (
            <small>{t.unavailable}</small>
          ) : (
            signedIn && (
              <a className="secondary-button" href={url} target="_blank" rel="noopener noreferrer">
                {t.pay} <ExternalLink size={16} aria-hidden="true" />
              </a>
            )
          )}
        </section>
      </div>
      {!signedIn && (
        <button type="button" className="primary-button" onClick={onRegister}>
          {t.register}
        </button>
      )}
    </>
  );
}
