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
