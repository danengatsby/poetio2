// A poem's public address: its original title in plain letters, then the first eight
// characters of its id, e.g. /poeme/roata-de-fum-si-stele-a7407c3a. The id part finds the
// poem, so a link keeps working after the title changes; the page then redirects to the
// current address. The title is always the original one, so every site language shares
// one address (the language is the ?lang= parameter, as for the other pages).

const SLUG_LENGTH = 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SAMPLE = /(?:^|-)(original-[1-6])$/;
const KEY = /(?:^|-)([0-9a-f]{8})$/i;

/** Lower-case ASCII words joined by hyphens: "Roata de fum și stele" → "roata-de-fum-si-stele". */
export function poemSlug(title: string) {
  const words = title
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/ß/g, 'ss')
    .replace(/[æÆ]/g, 'ae')
    .replace(/[œŒ]/g, 'oe')
    .replace(/[øØ]/g, 'o')
    .replace(/[łŁ]/g, 'l')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  let slug = '';
  for (const word of words) {
    const next = slug ? `${slug}-${word}` : word;
    if (next.length > SLUG_LENGTH) break;
    slug = next;
  }
  // One word longer than the limit is cut rather than dropped.
  return slug || (words[0] ?? '').slice(0, SLUG_LENGTH);
}

/** The part of the address that identifies the poem: the sample poems keep their whole id. */
export const poemKey = (id: string) => (id.startsWith('original-') ? id : id.slice(0, 8).toLowerCase());

/** The poem's page, without a language: /poeme/<slug>-<key>. */
export function poemPath(poem: { id: string; title: string }) {
  const slug = poemSlug(poem.title);
  return `/poeme/${slug ? `${slug}-` : ''}${poemKey(poem.id)}`;
}

/**
 * What an address segment after /poeme/ names: a whole id (the addresses used until
 * December 2026, and the sample poems), or the eight-character key at its end.
 */
export function parsePoemRef(ref: string): { id: string } | { prefix: string } | null {
  if (UUID.test(ref)) return { id: ref.toLowerCase() };
  const sample = ref.match(SAMPLE);
  if (sample) return { id: sample[1] };
  const key = ref.match(KEY);
  return key ? { prefix: key[1].toLowerCase() } : null;
}

/** The segment after /poeme/ in a poem's address, also used as ?poem= in the collection. */
export const poemRef = (poem: { path: string }) => poem.path.slice('/poeme/'.length);

/** Whether a ?poem= value (a title address or, in older links, an id) names the poem with this id. */
export function namesPoem(ref: string | undefined, id: string) {
  if (ref === id) return true;
  const parsed = ref ? parsePoemRef(ref) : null;
  if (!parsed) return false;
  return 'id' in parsed ? parsed.id === id.toLowerCase() : id.toLowerCase().startsWith(parsed.prefix);
}
