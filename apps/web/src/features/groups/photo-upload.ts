import type { GroupApi } from './types.ts';
import { uploadPhotoToPresignedUrl } from './http-api.ts';

export async function uploadPhoto(api: GroupApi, groupId: string, file: File) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type))
    throw new Error('Choose a JPEG, PNG or WebP image.');
  if (!file.size || file.size > api.getRules()['media.maxImageBytes'])
    throw new Error('This image is empty or too large. Choose a smaller photo.');
  const input = { mimeType: file.type, sizeBytes: file.size };
  const { uploadUrl, objectKey } = await api.requestPhotoUploadUrl(groupId, input);
  const demo =
    new URL(uploadUrl, 'http://localhost').searchParams.get('X-Mock-Presigned') === 'true';
  if (!demo) await uploadPhotoToPresignedUrl(uploadUrl, file, file.type);
  const previewUrl = demo
    ? await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Could not read this photo.'));
        reader.readAsDataURL(file);
      })
    : undefined;
  return api.confirmPhoto(groupId, { ...input, objectKey, previewUrl });
}
