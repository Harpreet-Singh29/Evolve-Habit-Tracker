import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import type { KickStarterMedia } from '../types';

const KICKSTARTER_DIR = 'kickstarter';
// Keep bridge messages and transient memory bounded, even for multi-GB media.
const CHUNK_SIZE = 256 * 1024;

export type MediaUploadProgress = (progress: number) => void;

export async function saveMedia(
  file: File,
  onProgress?: MediaUploadProgress,
): Promise<Pick<KickStarterMedia, 'storageKey' | 'size' | 'mimeType'>> {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('Motivation media can only be saved in the Android app.');
  }
  if (file.size === 0) throw new Error('The selected file is empty.');

  const id = createId();
  const extension = getSafeExtension(file.name);
  const path = `${KICKSTARTER_DIR}/${id}${extension}`;
  const totalChunks = Math.ceil(file.size / CHUNK_SIZE);

  try {
    for (let index = 0; index < totalChunks; index += 1) {
      const start = index * CHUNK_SIZE;
      const chunk = file.slice(start, Math.min(start + CHUNK_SIZE, file.size));
      const base64 = await blobToBase64(chunk);
      if (index === 0) {
        await Filesystem.writeFile({
          path,
          data: base64,
          directory: Directory.Data,
          recursive: true,
        });
      } else {
        await Filesystem.appendFile({ path, data: base64, directory: Directory.Data });
      }
      onProgress?.(Math.min(100, Math.round(((index + 1) / totalChunks) * 100)));
    }
  } catch (error) {
    // Do not leave a partial media file behind when a write fails.
    await deleteNativeFile(path).catch(() => undefined);
    throw error;
  }

  return {
    storageKey: path,
    size: file.size,
    mimeType: file.type || mimeTypeFromExtension(extension),
  };
}

export async function getMediaUrl(storageKey: string): Promise<string> {
  if (!storageKey) return '';
  if (!Capacitor.isNativePlatform()) {
    const saved = localStorage.getItem('kickstarter_' + storageKey);
    if (!saved) return '';
    return saved.startsWith('data:') ? saved : `data:application/octet-stream;base64,${saved}`;
  }

  const { uri } = await Filesystem.getUri({ path: storageKey, directory: Directory.Data });
  return Capacitor.convertFileSrc(uri);
}

export async function deleteMedia(storageKey: string): Promise<void> {
  if (!storageKey) return;
  if (!Capacitor.isNativePlatform()) {
    localStorage.removeItem('kickstarter_' + storageKey);
    return;
  }
  await deleteNativeFile(storageKey);
}

async function deleteNativeFile(path: string): Promise<void> {
  try {
    await Filesystem.deleteFile({ path, directory: Directory.Data });
  } catch (error) {
    // Missing files are already cleaned up; preserve other errors for the UI.
    if (!/does not exist|not found|no such file/i.test(errorMessage(error))) throw error;
  }
}

function createId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `m_${Date.now()}_${Math.random().toString(36).slice(2)}`;
}

function getSafeExtension(fileName: string): string {
  const match = /\.([a-zA-Z0-9]{1,10})$/.exec(fileName);
  return match ? `.${match[1].toLowerCase()}` : '';
}

function mimeTypeFromExtension(extension: string): string {
  const mimeTypes: Record<string, string> = {
    '.avif': 'image/avif', '.bmp': 'image/bmp', '.gif': 'image/gif', '.heic': 'image/heic',
    '.jpeg': 'image/jpeg', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
    '.3gp': 'video/3gpp', '.m4v': 'video/x-m4v', '.mkv': 'video/x-matroska',
    '.mov': 'video/quicktime', '.mp4': 'video/mp4', '.webm': 'video/webm',
    '.aac': 'audio/aac', '.flac': 'audio/flac', '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg',
    '.oga': 'audio/ogg', '.ogg': 'audio/ogg', '.opus': 'audio/opus', '.wav': 'audio/wav',
  };
  return mimeTypes[extension] ?? 'application/octet-stream';
}

function blobToBase64(blob: Blob): Promise<string> {
  return blob.arrayBuffer().then((buffer) => {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const subChunkSize = 0x8000;
    for (let offset = 0; offset < bytes.length; offset += subChunkSize) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + subChunkSize));
    }
    return btoa(binary);
  });
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
