import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_CHAT_IMAGES,
  MAX_CHAT_IMAGE_BYTES,
  parseChatImages,
} from './ai.images';

/** A real 1x1 PNG, so the magic-byte check sees a genuine image. */
const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8AAAAH/hQHpEwAAAABJRU5ErkJggg==';
const PNG = {
  mime_type: 'image/png',
  data_url: `data:image/png;base64,${PNG_BASE64}`,
};

test('no images is the normal case', () => {
  assert.deepEqual(parseChatImages(undefined), { ok: true, images: [] });
  assert.deepEqual(parseChatImages(null), { ok: true, images: [] });
  assert.deepEqual(parseChatImages([]), { ok: true, images: [] });
});

test('a JPEG, PNG or WebP data URL is accepted and forwarded as-is', () => {
  const result = parseChatImages([PNG]);
  assert.equal(result.ok, true);
  assert.equal(result.ok && result.images.length, 1);
  assert.equal(result.ok && result.images[0].mimeType, 'image/png');
  assert.equal(result.ok && result.images[0].dataUrl, PNG.data_url);
});

test('a remote URL, a non-image and a mismatched extension are rejected', () => {
  const remote = parseChatImages([{ mime_type: 'image/png', data_url: 'https://example.com/q.png' }]);
  assert.deepEqual(remote, { ok: false, reason: 'unsupported_format' });

  const svg = parseChatImages([{ mime_type: 'image/svg+xml', data_url: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' }]);
  assert.deepEqual(svg, { ok: false, reason: 'unsupported_format' });

  const html = parseChatImages([{ mime_type: 'image/png', data_url: 'data:text/html;base64,PHNjcmlwdD4=' }]);
  assert.deepEqual(html, { ok: false, reason: 'unsupported_format' });

  const wrongType = parseChatImages([{ mime_type: 'image/jpeg', data_url: PNG.data_url }]);
  assert.deepEqual(wrongType, { ok: false, reason: 'unsupported_format' });
});

test('a renamed file is caught by the magic bytes', () => {
  const fakePng = `data:image/png;base64,${Buffer.from('<html>not an image at all</html>').toString('base64')}`;
  assert.deepEqual(parseChatImages([{ mime_type: 'image/png', data_url: fakePng }]), {
    ok: false,
    reason: 'unsupported_format',
  });
});

test('an empty or oversized image is rejected', () => {
  assert.deepEqual(parseChatImages([{ mime_type: 'image/png', data_url: 'data:image/png;base64,' }]), {
    ok: false,
    reason: 'unsupported_format',
  });

  // A real PNG followed by padding: valid header, far too many bytes.
  const huge = `data:image/png;base64,${PNG_BASE64.replace(/=+$/, '')}${'A'.repeat(MAX_CHAT_IMAGE_BYTES + 400_000)}`;
  assert.deepEqual(parseChatImages([{ mime_type: 'image/png', data_url: huge }]), {
    ok: false,
    reason: 'too_large',
  });
});

test('more images than the limit are rejected, never silently dropped', () => {
  const tooMany = Array.from({ length: MAX_CHAT_IMAGES + 1 }, () => PNG);
  assert.deepEqual(parseChatImages(tooMany), { ok: false, reason: 'too_many' });

  const notAnArray = parseChatImages('data:image/png;base64,abc');
  assert.deepEqual(notAnArray, { ok: false, reason: 'invalid_request' });
});
