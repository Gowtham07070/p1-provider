import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SCAN_WAIT_DELAYS_MS, VERIFICATION_DOCUMENT_TYPES, documentTypeLabel, fileProblem, findSubmission, scanStep, sendProblem, uploadIntent,
} from '../services/document-flow.mjs';

test('a Replace link opens the screen for that verification document only', () => {
  assert.deepEqual(uploadIntent({ purpose: 'verification', documentType: 'BUSINESS_REGISTRATION' }),
    { context: 'VERIFICATION_DOCUMENT', documentType: 'BUSINESS_REGISTRATION', replacing: true });
  assert.deepEqual(uploadIntent({ purpose: ['verification'] }), { context: 'VERIFICATION_DOCUMENT', documentType: null, replacing: false });
  assert.deepEqual(uploadIntent({ purpose: 'portfolio', documentType: 'GST_CERTIFICATE' }), { context: 'VENDOR_PORTFOLIO', documentType: null, replacing: false });
});

test('an unknown or missing purpose chooses nothing, so a file is never filed as a portfolio photo by default', () => {
  assert.deepEqual(uploadIntent({}), { context: null, documentType: null, replacing: false });
  assert.deepEqual(uploadIntent(undefined), { context: null, documentType: null, replacing: false });
  assert.deepEqual(uploadIntent({ purpose: 'PORTFOLIO' }), { context: null, documentType: null, replacing: false });
  assert.deepEqual(uploadIntent({ purpose: 'verification', documentType: 'PASSWORD' }), { context: 'VERIFICATION_DOCUMENT', documentType: null, replacing: false });
});

test('document types read as plain words', () => {
  assert.equal(documentTypeLabel('BUSINESS_REGISTRATION'), 'Business registration');
  assert.equal(documentTypeLabel('GST_CERTIFICATE'), 'GST certificate');
  assert.equal(documentTypeLabel('TRADE_LICENCE'), 'Trade licence');
  assert.equal(documentTypeLabel(''), 'Document');
  assert.equal(documentTypeLabel(null), 'Document');
  assert.deepEqual([...VERIFICATION_DOCUMENT_TYPES], ['BUSINESS_REGISTRATION', 'GST_CERTIFICATE', 'OTHER']);
});

test('each file state maps to the next step while waiting for the scan', () => {
  assert.equal(scanStep('AVAILABLE'), 'ready');
  assert.equal(scanStep('QUARANTINED'), 'scan');
  assert.equal(scanStep('SCANNING'), 'wait');
  assert.equal(scanStep('UPLOADING'), 'wait');
  for (const state of ['REJECTED', 'DELETED', 'SOMETHING_NEW', undefined]) assert.equal(scanStep(state), 'failed');
  assert.match(fileProblem('REJECTED'), /did not accept/);
  assert.match(fileProblem('DELETED'), /removed/);
  assert.equal(fileProblem('SCANNING'), null);
  assert.equal(fileProblem('AVAILABLE'), null);
  assert.ok(SCAN_WAIT_DELAYS_MS.reduce((a, b) => a + b, 0) <= 40000);
});

test('the record already holding a file is found by its media id only', () => {
  const rows = [{ id: 'v1', mediaId: 'old' }, { id: 'v2', mediaId: 'new' }];
  assert.equal(findSubmission(rows, 'new')?.id, 'v2');
  assert.equal(findSubmission(rows, 'missing'), null);
  assert.equal(findSubmission(null, 'new'), null);
  assert.equal(findSubmission(rows, ''), null);
});

test('the send button explains what is still missing', () => {
  const file = { uri: 'file:///a.pdf' };
  assert.match(sendProblem({ context: null, documentType: null, title: '', file }), /portfolio photo or a verification document/);
  assert.match(sendProblem({ context: 'VERIFICATION_DOCUMENT', documentType: null, title: '', file }), /document type/);
  assert.match(sendProblem({ context: 'VENDOR_PORTFOLIO', documentType: null, title: 'ab', file }), /three characters/);
  assert.match(sendProblem({ context: 'VERIFICATION_DOCUMENT', documentType: 'GST_CERTIFICATE', title: '', file: null }), /Choose a file/);
  assert.equal(sendProblem({ context: 'VERIFICATION_DOCUMENT', documentType: 'GST_CERTIFICATE', title: '', file }), null);
  assert.equal(sendProblem({ context: 'VENDOR_PORTFOLIO', documentType: null, title: 'Stage setup', file }), null);
});

test('picking more portfolio photos adds to the list, skips repeats and stops at the batch limit', async () => {
  const { MAX_PORTFOLIO_BATCH, mergePicked } = await import('../services/document-flow.mjs');
  const photo = (n, size = 1000 + n) => ({ uri: `file:///p${n}.jpg`, name: `p${n}.jpg`, size, mimeType: 'image/jpeg' });
  assert.equal(MAX_PORTFOLIO_BATCH, 10);
  const first = mergePicked([], [photo(1), photo(2)]);
  assert.deepEqual(first.files.map(f => f.name), ['p1.jpg', 'p2.jpg']);
  assert.equal(first.dropped, 0);
  const again = mergePicked(first.files, [{ ...photo(2), uri: 'file:///copy-of-p2.jpg' }, photo(3)]);
  assert.deepEqual(again.files.map(f => f.name), ['p1.jpg', 'p2.jpg', 'p3.jpg']);
  const full = mergePicked([], Array.from({ length: 13 }, (_, i) => photo(i)));
  assert.equal(full.files.length, 10);
  assert.equal(full.dropped, 3);
  assert.deepEqual(mergePicked(null, [null, { uri: '', name: 'x' }, { uri: 'file:///y', name: '' }]).files, []);
});

test('photo picker results become files to send, with name and type taken from the path when the picker leaves them out', async () => {
  const { photoFiles, mergePicked } = await import('../services/document-flow.mjs');
  const files = photoFiles([
    { uri: 'file:///cache/ImagePicker/a.jpg', fileName: 'IMG_0001.jpg', fileSize: 2048, mimeType: 'image/jpeg', type: 'image' },
    { uri: 'file:///cache/ImagePicker/b%20c.PNG', fileName: null, type: 'image' },
    { uri: 'file:///cache/ImagePicker/d.heic' },
    { uri: 'file:///cache/ImagePicker/clip.mp4', type: 'video' },
    { uri: '' }, null,
  ]);
  assert.deepEqual(files, [
    { uri: 'file:///cache/ImagePicker/a.jpg', name: 'IMG_0001.jpg', size: 2048, mimeType: 'image/jpeg' },
    { uri: 'file:///cache/ImagePicker/b%20c.PNG', name: 'b c.PNG', size: null, mimeType: 'image/png' },
    { uri: 'file:///cache/ImagePicker/d.heic', name: 'd.heic', size: null, mimeType: 'image/heic' },
  ]);
  assert.deepEqual(photoFiles(undefined), []);
  // Six photos picked at once all make it into the list.
  const six = photoFiles(Array.from({ length: 6 }, (_, i) => ({ uri: `file:///cache/ImagePicker/${i}.jpg`, fileSize: 1000 + i, type: 'image' })));
  assert.equal(mergePicked([], six).files.length, 6);
});

test('photos sent together are numbered; a single photo keeps the title as typed, within 140 characters', async () => {
  const { portfolioItemTitle } = await import('../services/document-flow.mjs');
  assert.equal(portfolioItemTitle('  Wedding stage ', 0, 1), 'Wedding stage');
  assert.equal(portfolioItemTitle('Wedding stage', 0, 6), 'Wedding stage 1');
  assert.equal(portfolioItemTitle('Wedding stage', 5, 6), 'Wedding stage 6');
  const long = 'x'.repeat(140);
  assert.equal(portfolioItemTitle(long, 0, 1).length, 140);
  assert.equal(portfolioItemTitle(long, 9, 10).length, 140);
  assert.ok(portfolioItemTitle(long, 9, 10).endsWith(' 10'));
});

test('several documents go together, and each needs its own type before sending', async () => {
  const { MAX_DOCUMENT_BATCH, DOCUMENT_PICKER_TYPES, documentsProblem, pickedKey } = await import('../services/document-flow.mjs');
  assert.equal(MAX_DOCUMENT_BATCH, 5);
  assert.deepEqual([...DOCUMENT_PICKER_TYPES], ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);
  const gst = { name: 'gst.pdf', size: 1200 }, reg = { name: 'registration.jpg', size: 900 };
  assert.equal(pickedKey(gst), 'gst.pdf|1200');
  assert.match(documentsProblem([], {}), /Choose a document/);
  assert.match(documentsProblem([gst], {}), /Choose what this document is/);
  assert.match(documentsProblem([gst, reg], { [pickedKey(gst)]: 'GST_CERTIFICATE' }), /Choose what registration\.jpg is/);
  assert.match(documentsProblem([gst, reg, { name: 'x.pdf', size: 1 }], { [pickedKey(gst)]: 'GST_CERTIFICATE' }), /each document is \(2 left\)/);
  assert.equal(documentsProblem([gst, reg], { [pickedKey(gst)]: 'GST_CERTIFICATE', [pickedKey(reg)]: 'BUSINESS_REGISTRATION' }), null);
  assert.match(documentsProblem([gst], { [pickedKey(gst)]: 'PASSPORT' }), /Choose what this document is/, 'only known types count');
});

test('the document upload uses the shared screen parts, not the older cards', async () => {
  const { readFile } = await import('node:fs/promises');
  const page = await readFile(new URL('../app/(onboarding)/media.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(page, /SafeAreaView|ScreenHeader|StatusBadge|1\. What are you uploading\?|‹ Back/);
  assert.match(page, /title:intent\.replacing\?`Replace \$\{documentTypeLabel\(intent\.documentType\)\.toLowerCase\(\)\}`:'Upload documents'/);
  // Documents are added by type: tap the type, pick its file, and the file is labelled with that type.
  assert.match(page, /const pick=async\(presetType\?:string\)=>\{/);
  assert.match(page, /if\(presetType\)setDocTypes\(/);
  // One card per document type, each saying what counts and holding its own files, with a large Choose file button.
  assert.match(page, /onPress=\{\(\)=>void pick\(intent\.replacing\?undefined:value\)\}/);
  assert.match(page, /const own=rows\.filter\(/);
  assert.match(page, /\{added\?'Add another file':'Choose file'\}/);
  assert.match(page, /GST_CERTIFICATE:'Your GST certificate'/);
  assert.doesNotMatch(page, /Choose files first|What is this document\?|chooseType/, 'there is no files-first route any more');
});
