import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { isNative } from '../lib/platform';
import type { KickStarterMedia } from '../types';

export async function saveMedia(file: File): Promise<Pick<KickStarterMedia, 'storageKey' | 'size' | 'mimeType'>> {
  const id = crypto.randomUUID?.() ?? 'm_' + Date.now() + '_' + Math.random().toString(36).slice(2, 9);
  const fileName = file.name.replace(/[^a-zA-Z0-9.]/g, '_');
  const path = 'kickstarter/' + fileName;
  
  if (isNative()) {
    const base64 = await fileToBase64(file);
    await Filesystem.writeFile({
      path,
      data: base64,
      directory: Directory.Data,
      encoding: Encoding.UTF8,
    });
    return { storageKey: path, size: file.size, mimeType: file.type };
  } else {
    const base64 = await fileToBase64(file);
    localStorage.setItem('kickstarter_' + id, base64);
    return { storageKey: id, size: file.size, mimeType: file.type };
  }
}

export async function getMediaUrl(storageKey: string): Promise<string> {
  if (isNative()) {
    const result = await Filesystem.getUri({
      path: storageKey,
      directory: Directory.Data,
    });
    return result.uri;
  } else {
    const base64 = localStorage.getItem('kickstarter_' + storageKey);
    return base64 ? 'data:video/mp4;base64,' + base64 : '';
  }
}

export async function deleteMedia(storageKey: string): Promise<void> {
  if (isNative()) {
    await Filesystem.deleteFile({ path: storageKey, directory: Directory.Data });
  } else {
    localStorage.removeItem('kickstarter_' + storageKey);
  }
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}