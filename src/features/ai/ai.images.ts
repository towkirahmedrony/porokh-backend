/**
 * Images for Piku.
 *
 * Kado accepts images only as an `image_url` content part holding an inline
 * base64 data URL (remote URLs are rejected), and the whole request body must
 * stay under 2 MiB. Everything below exists to keep a student's photo inside
 * those limits and to reject anything that is not a real JPEG, PNG or WebP.
 */

export const MAX_CHAT_IMAGES = 2;
/** Decoded bytes per image; base64 adds roughly a third on top. */
export const MAX_CHAT_IMAGE_BYTES = 1_000_000;
/** Decoded bytes for all images in one request. 1.8 MB decoded is ~2.4 MB of
 *  base64, so the cap is applied to the encoded length the body really carries. */
export const MAX_CHAT_IMAGE_BASE64_TOTAL = 1_900_000;

const DATA_URL_PATTERN = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/;

/** Magic bytes, so a renamed file or a script in disguise never reaches Kado. */
const looksLikeDeclaredType = (mimeType: string, bytes: Buffer): boolean => {
  if (bytes.length < 12) return false;
  if (mimeType === 'image/jpeg') return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (mimeType === 'image/png') {
    return bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  }
  if (mimeType === 'image/webp') {
    return bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP';
  }
  return false;
};

export interface ParsedChatImage {
  mimeType: string;
  /** The exact data URL Kado receives in `image_url.url`. */
  dataUrl: string;
  bytes: number;
}

export type ChatImageRejection = 'invalid_request' | 'too_many' | 'unsupported_format' | 'too_large';

export type ChatImageResult =
  | { ok: true; images: ParsedChatImage[] }
  | { ok: false; reason: ChatImageRejection };

/**
 * Validates the images of one chat turn. A missing or empty list is fine —
 * most questions are text only.
 */
export const parseChatImages = (raw: unknown): ChatImageResult => {
  if (raw === undefined || raw === null) return { ok: true, images: [] };
  if (!Array.isArray(raw)) return { ok: false, reason: 'invalid_request' };
  if (raw.length === 0) return { ok: true, images: [] };
  if (raw.length > MAX_CHAT_IMAGES) return { ok: false, reason: 'too_many' };

  const images: ParsedChatImage[] = [];
  let encodedTotal = 0;

  for (const entry of raw) {
    const item = (entry && typeof entry === 'object' ? entry : {}) as { data_url?: unknown; mime_type?: unknown };
    if (typeof item.data_url !== 'string') return { ok: false, reason: 'unsupported_format' };

    const match = DATA_URL_PATTERN.exec(item.data_url.trim());
    if (!match) return { ok: false, reason: 'unsupported_format' };

    const mimeType = match[1];
    const base64 = match[2];
    if (typeof item.mime_type === 'string' && item.mime_type !== mimeType) {
      return { ok: false, reason: 'unsupported_format' };
    }

    const bytes = Buffer.from(base64, 'base64');
    if (bytes.length === 0 || bytes.length > MAX_CHAT_IMAGE_BYTES) return { ok: false, reason: 'too_large' };
    if (!looksLikeDeclaredType(mimeType, bytes)) return { ok: false, reason: 'unsupported_format' };

    encodedTotal += item.data_url.length;
    if (encodedTotal > MAX_CHAT_IMAGE_BASE64_TOTAL) return { ok: false, reason: 'too_large' };

    images.push({ mimeType, dataUrl: item.data_url.trim(), bytes: bytes.length });
  }

  return { ok: true, images };
};
