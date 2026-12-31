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

test('a sent quote is fixed: no editing or PDF changes; a new quote replaces it (a revised one once changes are asked), or it is withdrawn', async () => {
  const [detail, lead, create] = await Promise.all([read('app/quotations/[quotationId].tsx'), read('app/enquiries/[inquiryId].tsx'), read('app/quotations/create.tsx')]);
  assert.match(detail, /const asked = !draft && open_ \? requests\.find\(request => request\.state === 'OPEN'\) : undefined;/);
  assert.match(detail, /\) : asked \? \(\s*<View style=\{\{ gap: 10 \}\}>\s*<Button label="Send a revised quote"/);
  // Nothing asked: no button of its own for a new quote (the user's rule: no new standalone buttons). The line points to the chat's Send
  // quote, which offers one in its place, and says so only while Keystone takes one (revisable); then only Withdraw.
  assert.match(detail, /\{`A sent quote can’t be edited\.\$\{again\?\.offer \? ' To send a new one, use Send quote in your chat with them\.' : ''\}`\}<\/Text>\s*<Button label="Withdraw quote"/);
  assert.doesNotMatch(detail, /<Button label=\{NEW_QUOTE\} icon="edit" variant="secondary"/);
  assert.equal((detail.match(/<Button label=\{NEW_QUOTE\}/g) ?? []).length, 1, 'only the declined, withdrawn or expired footer has it');
  // Withdrawing promises a new quote later only while Keystone takes one; otherwise it warns that it is final.
  assert.match(detail, /`The customer can no longer approve it\.\$\{data\?\.revisable === true \? ' You can still send them a new quote later\.' : ' You can’t undo this\.'\}`/);
  assert.doesNotMatch(detail, /A sent quote can’t be changed/);
  assert.doesNotMatch(detail, /label="Revise quote"/);
  // Declined, withdrawn or expired need not be the end: the same revise action, as "Send a new quote", with its line, only while the
  // quote's own revisable says one can be sent (never from the status alone).
  assert.match(detail, /const again = quoteAgain\(data\.status, data\.revisable\);/);
  assert.match(detail, /const footer = !open_ \? \(again\?\.offer \? \([\s\S]*?\{again\.line\}<\/Text>\s*<Button label=\{NEW_QUOTE\} icon="edit" disabled=\{working\} onPress=\{revise\} \/>/);
  assert.match(detail, /const revise = \(\) => router\.push\(\{ pathname: '\/quotations\/create', params: \{ inquiryId: data\.inquiryId, revisionOf: data\.id,/);
  // The PDF can only change on a draft.
  assert.match(detail, /\{draft \? \(\s*<View style=\{\{ marginTop: 10 \}\}>\s*<Button label=\{upload/);
  // The lead: an open quote opens; after a decline, a withdrawal or expiry the next step is a new quote (a new version: one quote per request).
  assert.match(lead, /live \? <Button label="Open your quote"/);
  // Offered only from that quote's own revisable (its detail, read with the lead), never from its status: not revisable, no button at
  // all (one quote per request, so there is none to create either), and no "You can still send them a new quote." line.
  assert.match(lead, /const last = endedQuote\(nextQuotes\);\s*const detail = last \? await quotations\.get\(last\.id, \{ signal: controller\.signal \}\)\.catch\(\(\) => undefined\) : undefined;/);
  assert.match(lead, /const again = ended \? quoteAgain\(ended\.status, endedDetail\?\.id === ended\.id && endedDetail\.revisable === true\) : null;/);
  assert.match(lead, /: ended \? \(again\?\.offer \? <Button label=\{NEW_QUOTE\} icon="receipt" onPress=\{\(\) => newQuote\(ended\.id\)\} \/> : undefined\)/);
  assert.match(lead, /<Banner tone="brand" icon="receipt" title=\{again\.title\}>\{again\.line \|\| null\}<\/Banner>/);
  assert.match(lead, /params: \{ inquiryId: inquiry\.id, revisionOf: id \}/);
  // A new version of an open quote is sent in one go: while it is written the customer sees theirs "being updated".
  assert.match(create, /const oneGo = !!source && replacesOpenQuote\(source\.status\);/);
  assert.match(create, /\{oneGo \? <Text style=\{\[type\.sub, \{ color: t\.secondary, textAlign: 'center' \}\]\}>\{REPLACES_NOTE\}<\/Text>\s*: <Button label="Save as draft"/);
  assert.match(create, /if \(!send && oneGo\) return;/);
  assert.match(create, /\$\{oneGo \? ' It replaces the one they have\.' : ''\}/);
  // If its send then fails, the alert says the customer sees theirs being updated until it is sent (sendFailure's replacing).
  assert.match(create, /const said = sendFailure\(\{[\s\S]*?replacing: oneGo,\s*\}\);/);
});
