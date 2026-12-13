import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildReportUpdate,
  parseReportScreenshot,
  validateCreateReport,
} from './reports.validation';
import { CreateReportDTO } from './reports.types';
import { SupportValidationError } from '../support/support.errors';

const VALID_UUID = '123e4567-e89b-12d3-a456-426614174000';

test('ignores a client-supplied screenshot_url (no upload, no stored URL)', () => {
  const data: CreateReportDTO = {
    type: 'question',
    report_reason: 'wrong_answer',
    screenshot_url: 'https://evil.example/x.png',
  };
  // Validation does not reject it, but nothing reads it: without an uploaded
  // screenshot `createReport` stores null.
  validateCreateReport(data);
  assert.equal(parseReportScreenshot(data.screenshot), null);
});

test('accepts an absent screenshot and a well-shaped one', () => {
  assert.equal(parseReportScreenshot(null), null);
  assert.equal(parseReportScreenshot(undefined), null);
  assert.deepEqual(
    parseReportScreenshot({
      data_url: 'data:image/png;base64,AAA',
      mime_type: 'image/png',
      file_name: '  shot.png ',
    }),
    { data_url: 'data:image/png;base64,AAA', mime_type: 'image/png', file_name: 'shot.png' }
  );
});

test('rejects an oversized data_url before any other screenshot handling', () => {
  const oversized = {
    data_url: `data:image/png;base64,${'A'.repeat(2_900_001)}`,
    mime_type: 'image/png',
    file_name: 'big.png',
  };
  assert.throws(() => parseReportScreenshot(oversized), SupportValidationError);

  // Exactly at the cap the length check passes (the data-URL pattern itself
  // is validated later by parseSupportAttachment).
  const atCap = parseReportScreenshot({
    data_url: 'A'.repeat(2_900_000),
    mime_type: 'image/png',
    file_name: 'big.png',
  });
  assert.equal(atCap?.data_url.length, 2_900_000);
});

test('validates report type and target ids before any upload', () => {
  validateCreateReport({ type: 'question', target_question_id: VALID_UUID });
  validateCreateReport({ type: 'bug_report' });
  validateCreateReport({ type: 'user', target_user_id: null, target_exam_id: '' });

  assert.throws(() => validateCreateReport({ type: 'nope' }), SupportValidationError);
  assert.throws(() => validateCreateReport({}), SupportValidationError);
  assert.throws(
    () => validateCreateReport({ type: 'question', target_question_id: 'question-1' }),
    SupportValidationError
  );
  assert.throws(
    () => validateCreateReport({ type: 'message', target_message_id: 'abc' }),
    SupportValidationError
  );
  assert.throws(
    () => validateCreateReport({ type: 'user', target_user_id: 42 }),
    SupportValidationError
  );
});

test('rejects malformed screenshots instead of storing them', () => {
  assert.throws(() => parseReportScreenshot('data:image/png;base64,AAA'), SupportValidationError);
  assert.throws(() => parseReportScreenshot({ mime_type: 'image/png' }), SupportValidationError);
  assert.throws(
    () => parseReportScreenshot({ data_url: '', mime_type: 'image/png', file_name: 'x.png' }),
    SupportValidationError
  );
  assert.throws(
    () => parseReportScreenshot({ data_url: 'x', mime_type: 'image/png', file_name: '   ' }),
    SupportValidationError
  );
});

test('whitelists an admin report update to status and a trimmed reply', () => {
  assert.deepEqual(
    buildReportUpdate({
      status: 'resolved',
      admin_reply: '  Fixed, thanks. ',
      screenshot_url: 'https://evil.example/x.png',
      resolved_by: 'someone-else',
      type: 'bug_report',
    }),
    { status: 'resolved', admin_reply: 'Fixed, thanks.' }
  );
  assert.deepEqual(buildReportUpdate({ status: 'pending' }), { status: 'pending' });
  assert.deepEqual(buildReportUpdate({ admin_reply: 'note' }), { admin_reply: 'note' });
  assert.deepEqual(buildReportUpdate({}), {});
});

test('rejects an unknown status, a non-string reply and an over-long reply', () => {
  assert.throws(() => buildReportUpdate({ status: 'done' }), SupportValidationError);
  assert.throws(() => buildReportUpdate({ admin_reply: 42 }), SupportValidationError);
  assert.throws(
    () => buildReportUpdate({ admin_reply: 'x'.repeat(2001) }),
    SupportValidationError
  );
});
