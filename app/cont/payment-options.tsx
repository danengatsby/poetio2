import { registrationFee, type Reader } from '@/lib/reader';
import type { readerCopy } from './copy';
import { ExternalLink } from 'lucide-react';

export default function PaymentOptions({
  t,
  url,
  onFree,
  reader,
  onRegister,
}: {
  t: ReturnType<typeof readerCopy>;
  url: string;
  onFree: () => void;
  reader: Reader | null;
  onRegister: () => void;
}) {
  if (reader?.role === 'paid')
    return (
      <>
        <p>{t.paid}</p>
        <button type="button" className="primary-button" onClick={onFree}>
          {t.account}
        </button>
      </>
    );
  return (
    <>
      <p>{reader ? t.active : t.preview}</p>
      <div className="registration-options">
        <section>
          <h2>{t.free}</h2>
          <strong>0 RON</strong>
          {reader && (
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
            reader && (
              <a
                className="secondary-button"
                href={url + `?client_reference_id=${reader.reference}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t.pay} <ExternalLink size={16} aria-hidden="true" />
              </a>
            )
          )}
        </section>
      </div>
      {reader && url && (
        <p className="payment-note">
          <small>
            {t.verification}
            <br />
            {t.reference} · <code>{reader.reference}</code>
          </small>
        </p>
      )}
      {!reader && (
        <button type="button" className="primary-button" onClick={onRegister}>
          {t.register}
        </button>
      )}
    </>
  );
}
