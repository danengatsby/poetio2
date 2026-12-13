import { test, expect } from './test.mjs';
import { OWNER_EMAIL } from './fixture.mjs';
import { readFileSync } from 'node:fs';

test('an editor publishes, revises and removes subtitles on two films', async ({ page, request, baseURL }) => {
  const owner = { 'x-poetio-owner': OWNER_EMAIL, Origin: baseURL };
  const file = crypto.randomUUID();
  const upload = await request.post('/api/video-files', {
    headers: { ...owner, 'Content-Type': 'video/mp4', 'X-File-Name': 'clip.mp4', 'X-Upload-Id': file },
    data: readFileSync(new URL('../fixtures/media/clip.mp4', import.meta.url)),
  });
  expect(upload.status()).toBe(201);
  for (const lang of ['ro', 'it']) {
    const id = crypto.randomUUID(),
      // Unique per run: a retry shares the database with the attempt that failed.
      title = 'Film test ' + lang + ' ' + id.slice(0, 8);
    const data = {
      id,
      title,
      author: 'Editor',
      description: '',
      file_id: file,
      subtitle_language: lang,
      subtitle_text: 'WEBVTT\n\n00:00.000 --> 00:01.000\nVers',
    };
    await expect.poll(async () => (await request.post('/api/videos', { headers: owner, data })).status()).toBe(201);
    await page.goto('/video/' + id);
    await expect(page.locator('track')).toHaveAttribute('srclang', lang);
    await page.locator('.transcript summary').click();
    await expect(page.locator('.transcript button')).toHaveText('Vers');
    await page.locator('.video-subtitles').click();
    await expect(page.locator('.video-subtitles')).toHaveAttribute('aria-pressed', 'true');
    await page.goto('/video');
    // The lists are rendered on the server: a click before React hydrates the page does nothing.
    await expect(async () => {
      await page.getByRole('button', { name: new RegExp(title) }).click();
      await expect(page.locator('dialog track, [role=dialog] track')).toHaveAttribute(
        'src',
        '/api/videos/' + id + '/subtitles',
        { timeout: 2000 },
      );
    }).toPass();
    await page.setExtraHTTPHeaders({ 'x-poetio-owner': OWNER_EMAIL });
    await page.goto('/admin/video');
    const titleField = page.getByLabel('Titlu', { exact: true });
    await expect(async () => {
      await page.getByRole('button', { name: new RegExp(title) }).click();
      await expect(titleField).toHaveValue(title, { timeout: 2000 });
    }).toPass();
    // Opening a film moves focus to its title on the next frame; typing before that lands there.
    await expect(titleField).toBeFocused();
    await page.getByLabel('Subtitrare WebVTT').fill(data.subtitle_text.replace('Vers', 'Vers revizuit'));
    await page.getByRole('button', { name: 'Previzualizare ca cititor' }).click();
    await expect(page.getByRole('dialog').locator('track')).toHaveAttribute('src', /^blob:/);
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /Înapoi la editor/ })
      .click();
    await page.getByRole('button', { name: 'Salvează video' }).click();
    await expect
      .poll(async () => (await request.get('/api/videos/' + id + '/subtitles')).text())
      .toContain('Vers revizuit');
    await page.getByLabel('Subtitrare WebVTT').fill('');
    await page.getByRole('button', { name: 'Salvează video' }).click();
    await expect.poll(async () => (await request.get('/api/videos/' + id + '/subtitles')).status()).toBe(404);
    expect((await request.delete('/api/videos/' + id, { headers: owner, data: { revision: 3 } })).ok()).toBe(true);
  }
});
