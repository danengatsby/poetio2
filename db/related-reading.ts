import type { Database } from './poems';

// Page references belong to a specific PDF edition. Do not retain them if the file is replaced.
const links = [
  {
    file: 'ccd7a18f-7af1-42f7-8ef7-3527b40958d8',
    page: 101,
    video: '9236af2a-f00d-4bfe-8cc6-bac50dd7b3a5',
    title: 'Iubește-o, dar las-o sălbatică',
  },
];
export async function videoForBook(db: Database, file: string) {
  const entry = links.find(item => item.file === file);
  if (!entry) return;
  const video = await db
    .prepare('SELECT id,title FROM videos WHERE id=? AND title=?')
    .bind(entry.video, entry.title)
    .first<{ id: string; title: string }>();
  if (video) return { ...video, page: entry.page };
}
export async function bookForVideo(db: Database, id: string, title: string) {
  const entry = links.find(item => item.video === id && item.title === title);
  if (!entry) return;
  const book = await db
    .prepare('SELECT id,title FROM books WHERE file_id=? LIMIT 1')
    .bind(entry.file)
    .first<{ id: string; title: string }>();
  if (book) return { ...book, page: entry.page };
}
