import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import test from 'node:test';

const packageJson = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const source = await readFile(new URL('../photo-uploader-entry.js', import.meta.url), 'utf8');
const appSource = await readFile(new URL('../app.js', import.meta.url), 'utf8');
const pageSource = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const stylesheet = await readFile(new URL('../styles.css', import.meta.url), 'utf8');

test('the photo workflow bundles standalone Cropper.js', () => {
  assert.ok(packageJson.dependencies.cropperjs);
  assert.match(source, /aspectRatio:\s*3\s*\/\s*4/);
});

test('portrait photos divide into a square image and plain identity strip', () => {
  assert.match(stylesheet, /\.plant-card__image-wrap\s*{[^}]*aspect-ratio:\s*3\s*\/\s*4/);
  assert.match(stylesheet, /\.plant-card__heading\s*{[^}]*height:\s*25%/);
  assert.match(stylesheet, /\.plant-card__heading::before\s*{[^}]*background:\s*rgba\(244,247,241,\.5\)/);
  assert.doesNotMatch(stylesheet, /\.plant-card__heading::before\s*{[^}]*radial-gradient/);
  assert.match(stylesheet, /\.plant-card__badges\s*{[^}]*flex-direction:\s*column/);
  assert.match(pageSource, /plant-card__image-wrap[\s\S]*plant-card__heading[\s\S]*plant-card__body/);
});

test('the deployable photo editor assets have been built', async () => {
  for (const asset of ['photo-uploader.js', 'photo-uploader.css']) {
    const details = await stat(new URL(`../vendor/${asset}`, import.meta.url));
    assert.ok(details.size > 1_000, `${asset} should contain the bundled uploader`);
  }
});

test('existing-plant photos remain visibly pending until a timeline entry is saved', () => {
  assert.match(appSource, /timelinePhotoDraft/);
  assert.match(appSource, /hasUnsavedTimelinePhoto/);
  assert.match(appSource, /Close and discard it\?/);
  assert.match(appSource, /capturedOn,[\s\S]*?addedAt:[\s\S]*?note,/);
  assert.match(appSource, /await persistInventory\('Photo history updated\.'\)/);
});

test('a legacy main photo can be dated without uploading it again', () => {
  assert.match(appSource, /pendingExistingPhotoUrl/);
  assert.match(appSource, /state\.pendingExistingPhotoUrl\s*\|\|\s*await uploadPlantPhoto\(/);
  assert.match(appSource, /beginDatingExistingPhoto\(photo, specimen\)/);
  assert.match(appSource, /if \(!datingExistingPhoto\)\s*{\s*specimen\.imageAlt/);
  assert.match(pageSource, /id="save-timeline-photo"/);
});

test('saved photo feedback, deletion and original recovery are available', () => {
  assert.match(pageSource, /id="timeline-photo-preview"/);
  assert.match(pageSource, />Save photo</);
  assert.match(appSource, /Added to the photo library\. It is highlighted below\./);
  assert.match(appSource, /removeTimelinePhoto\(photo, specimen, remove\)/);
  assert.match(appSource, /Restore original photo/);
  assert.match(appSource, /capturedOn:\s*null/);
});
