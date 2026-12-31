import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { PDF_ITEM_TITLE, cleanAmount, dayLabel, estimate, fileSize, isPdfQuote, money, presetFor, quotePayload, quoteProblem, validUntilIn } from '../services/quote-form.mjs';
import { sendFailure } from '../services/quote-chat.mjs';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const now = new Date(2026, 11, 16, 10, 0);
const base = { mode: 'items', items: [{ title: 'Stage decor', quantity: 2, unitPrice: '12500' }], total: '', validUntil: validUntilIn(15, now), tax: '', discount: '', hasPdf: false };

test('amounts: typing keeps digits and two decimals; the server gets a clean amount', () => {
  assert.equal(cleanAmount('₹1,25,000.509'), '125000.50');
  assert.equal(cleanAmount('12a3'), '123');
  assert.equal(money('1,250.'), '1250');
  assert.equal(money(''), null);
  assert.equal(money('.'), null);
});

test('the running estimate adds items and tax, takes off the discount, and never goes below zero', () => {
  const items = [{ quantity: 2, unitPrice: '12500' }, { quantity: 1, unitPrice: '999.50' }];
  assert.deepEqual(estimate(items), { subtotal: 25999.5, total: 25999.5 });
  assert.deepEqual(estimate(items, '1800', '500'), { subtotal: 25999.5, total: 27299.5 });
  assert.equal(estimate([{ quantity: 1, unitPrice: '100' }], '', '500').total, 0);
});

test('validity presets are days from today, and a date matches its preset', () => {
  assert.equal(validUntilIn(15, now), '2026-12-31');
  assert.equal(validUntilIn(30, now), '2027-01-15');
  assert.equal(presetFor('2026-12-31', now), 15);
  assert.equal(presetFor('2026-12-30', now), null);
  assert.equal(dayLabel('2026-02-30'), '');
  assert.ok(dayLabel('2027-01-09').includes('Jan'));
});

test('what is missing is said in plain words, item quotes and PDF quotes alike', () => {
  assert.equal(quoteProblem(base, now), '');
  assert.equal(quoteProblem({ ...base, items: [{ title: '', quantity: 1, unitPrice: '' }] }, now), 'Add at least one item with a price.');
  assert.equal(quoteProblem({ ...base, items: [{ title: '', quantity: 1, unitPrice: '500' }] }, now), 'Give every item a name.');
  assert.equal(quoteProblem({ ...base, items: [{ title: 'Lights', quantity: 1, unitPrice: '' }] }, now), 'Give every item a price.');
  assert.equal(quoteProblem({ ...base, validUntil: validUntilIn(0, now) }, now), 'Pick a date after today for “Valid until”.');
  const pdf = { ...base, mode: 'pdf', items: [] };
  assert.equal(quoteProblem(pdf, now), 'Choose your quotation PDF.');
  assert.equal(quoteProblem({ ...pdf, hasPdf: true }, now), 'Enter the total the customer pays, as on your PDF.');
  assert.equal(quoteProblem({ ...pdf, hasPdf: true, total: '45000' }, now), '');
});

test('the request: items as typed, blank rows dropped, never a total; a PDF quote is one line for its total', () => {
  const items = quotePayload({ ...base, items: [...base.items, { title: '', quantity: 1, unitPrice: '' }], tax: '1800', inclusions: '  Setup  ' });
  assert.deepEqual(items.items, [{ title: 'Stage decor', quantity: 2, unitPrice: '12500' }]);
  assert.equal(items.taxAmount, '1800');
  assert.equal(items.inclusions, 'Setup');
  assert.equal(items.validUntil, `${validUntilIn(15, now)}T23:59:59.000Z`);
  assert.ok(!('totalAmount' in items) && !('subtotal' in items));
  const pdf = quotePayload({ ...base, mode: 'pdf', total: '45,000', tax: '1800', hasPdf: true });
  assert.deepEqual(pdf.items, [{ title: PDF_ITEM_TITLE, quantity: 1, unitPrice: '45000' }]);
  assert.ok(!('taxAmount' in pdf), 'a PDF total already includes tax');
  assert.equal(isPdfQuote(pdf), true);
  assert.equal(isPdfQuote(items), false);
});

test('file sizes read naturally', () => {
  assert.equal(fileSize(2.4 * 1024 * 1024), '2.4 MB');
  assert.equal(fileSize(180 * 1024), '180 KB');
  assert.equal(fileSize(0), '');
});

test('the quote screens: two ways to quote, one tap to send with the PDF, and a PDF the partner can open, add or replace', async () => {
  const [create, detail, docs] = await Promise.all([read('app/quotations/create.tsx'), read('app/quotations/[quotationId].tsx'), read('services/quote-documents.ts')]);
  assert.match(create, /\{ value: 'pdf', label: 'Upload PDF' \}, \{ value: 'items', label: 'Enter details' \}/);
  // PDF first, unless the chat's Send quote chose how (`opening` is only ever set from a chat).
  assert.match(create, /useState<QuoteMode>\(opening \?\? 'pdf'\)/);
  assert.match(create, /type: \['application\/pdf'\]/);
  // Send = save, upload and attach the PDF, then send; a failure after saving opens the saved draft rather than losing it.
  assert.match(create, /await quoteDocuments\.upload\(quote\.id, pdf, setStep\);[\s\S]*if \(send\) \{ setStep\('sending'\); await quotations\.send\(quote\.id\); \}/);
  assert.match(create, /const said = sendFailure\(/);
  assert.equal(sendFailure({ sent: false, chat: false, reason: 'Upload failed', pdf: true }).title, 'Your quote is saved as a draft');
  // Buttons stay unclickable until the quote is complete, and say what is missing.
  assert.match(create, /disabled=\{busy \|\| !!problem\}/);
  assert.match(docs, /'QUOTATION_DOCUMENT'/);
  assert.match(docs, /\/attach`/);
  assert.match(detail, /disabled=\{working \|\| missingPdf(?: \|\| lapsed)?\}/);
  assert.match(detail, /quoteDocuments\.open\(doc\.id\)/);
});

test('a sent quote is fixed: no editing or PDF changes, only withdrawing, or a revision once the customer asks for changes', async () => {
  const [detail, lead] = await Promise.all([read('app/quotations/[quotationId].tsx'), read('app/enquiries/[inquiryId].tsx')]);
  assert.match(detail, /const asked = !draft && open_ \? requests\.find\(request => request\.state === 'OPEN'\) : undefined;/);
  assert.match(detail, /\) : asked \? \(\s*<View style=\{\{ gap: 10 \}\}>\s*<Button label="Send a revised quote"/);
  assert.match(detail, /A sent quote can’t be changed\. If the customer asks for changes, you can send a revised one\./);
  assert.doesNotMatch(detail, /label="Revise quote"/);
  // The PDF can only change on a draft.
  assert.match(detail, /\{draft \? \(\s*<View style=\{\{ marginTop: 10 \}\}>\s*<Button label=\{upload/);
  assert.match(lead, /live \? <Button label="Open your quote"/);
  assert.doesNotMatch(lead, /Send a new quote/);
});
