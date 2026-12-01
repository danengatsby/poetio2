import { permanentRedirect } from 'next/navigation';
import { languagePath } from '@/lib/content-metadata';
import { isSiteLanguage } from '@/lib/site-language';

export const dynamic = 'force-dynamic';

// Each poem has its page under /poeme/; the list of poems is the home page's collection.
export default async function PoemsIndex(props: { searchParams: Promise<{ lang?: string }> }) {
  const { lang } = await props.searchParams;
  permanentRedirect(languagePath('/', isSiteLanguage(lang) ? lang : 'ro') + '#collection');
}
