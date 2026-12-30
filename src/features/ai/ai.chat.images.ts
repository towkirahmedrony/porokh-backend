import { v2 as cloudinary } from 'cloudinary';
import type { ParsedChatImage } from './ai.images';

/**
 * Durable storage for Piku question photos.
 *
 * The chat record keeps a Cloudinary URL per image so reopening a thread shows
 * the same photo. Kado still receives the validated inline base64 data URL in
 * the turn that asks the question; the URL is what history hydrates from.
 */
export interface StoredChatImage {
  url: string;
  mime_type: string;
  public_id: string;
}

export class ChatImageStorageError extends Error {
  readonly status = 502;

  constructor(message = 'Chat image storage failed') {
    super(message);
    this.name = 'ChatImageStorageError';
  }
}

let configured = false;

const configureCloudinary = (): void => {
  if (configured) return;
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true,
  });
  configured = true;
};

export const isChatImageStorageConfigured = (): boolean =>
  Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_API_SECRET,
  );

export const uploadChatImages = async (
  images: ParsedChatImage[],
  userId: string,
): Promise<StoredChatImage[]> => {
  if (images.length === 0) return [];
  if (!isChatImageStorageConfigured()) {
    throw new ChatImageStorageError('Chat image storage is not configured');
  }

  configureCloudinary();
  const uploaded: StoredChatImage[] = [];

  for (const image of images) {
    try {
      const result = await cloudinary.uploader.upload(image.dataUrl, {
        folder: `porokh_chat/${userId}`,
        resource_type: 'image',
        allowed_formats: ['jpg', 'jpeg', 'png', 'webp'],
      });
      uploaded.push({
        url: result.secure_url,
        mime_type: image.mimeType,
        public_id: result.public_id,
      });
    } catch {
      await destroyChatImages(uploaded.map((item) => item.public_id));
      throw new ChatImageStorageError('Chat image upload failed');
    }
  }

  return uploaded;
};

/** Best-effort cleanup: never masks the failure that triggered it. */
export const destroyChatImages = async (publicIds: string[]): Promise<void> => {
  if (publicIds.length === 0 || !isChatImageStorageConfigured()) return;
  configureCloudinary();
  for (const publicId of publicIds) {
    if (!publicId) continue;
    try {
      await cloudinary.uploader.destroy(publicId);
    } catch {
      // Cleanup is best effort.
    }
  }
};
