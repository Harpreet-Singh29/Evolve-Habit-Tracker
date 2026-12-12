import { useState, useCallback, useRef } from 'react';
import { Modal } from '../../components/ui';
import { Icon } from '../../components/ui';
import { deleteMedia, saveMedia } from '../../lib/kickstarter-storage';
import type { KickStarterMedia, KickStarterMediaType } from '../../types';

const EMPTY_MEDIA: KickStarterMedia[] = [];

interface KickStarterFormProps {
  open: boolean;
  onClose: () => void;
  onSave: (media: KickStarterMedia[]) => void;
  sourceIndex: number;
  initialMedia?: KickStarterMedia[];
  isEditing: boolean;
}

export function KickStarterForm({
  open,
  onClose,
  onSave,
  sourceIndex,
  initialMedia = EMPTY_MEDIA,
  isEditing,
}: KickStarterFormProps) {
  const [mediaItems, setMediaItems] = useState<KickStarterMedia[]>(initialMedia);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [uploadProgress, setUploadProgress] = useState<Record<string, { label: string; progress: number }>>({});
  const [busy, setBusy] = useState(false);
  const pendingKeys = useRef(new Set<string>());
  const addedStorageKeys = useRef(new Set<string>());

  const flash = useCallback((text: string, ok = true) => {
    setMsg({ text, ok });
    setTimeout(() => setMsg(null), 3000);
  }, []);

  const handleAddMedia = async (type: KickStarterMediaType) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = type === 'text' ? 'text/plain' : type + '/*';
    input.multiple = false;
    
    const file = await new Promise<File | null>((resolve) => {
      input.onchange = () => resolve(input.files?.[0] ?? null);
      input.oncancel = () => resolve(null);
      document.body.appendChild(input);
      input.click();
    });
    input.remove();

    if (!file) return;

    const progressKey = crypto.randomUUID();
    pendingKeys.current.add(progressKey);
    setBusy(true);
    setUploadProgress((prev) => ({ ...prev, [progressKey]: { label: file.name, progress: 0 } }));

    try {
      const media = await saveMedia(file, (progress) => {
        setUploadProgress((prev) => ({
          ...prev,
          [progressKey]: { label: file.name, progress },
        }));
      });
      addedStorageKeys.current.add(media.storageKey);
      const newMedia: KickStarterMedia = {
        id: crypto.randomUUID(),
        type,
        storageKey: media.storageKey,
        size: media.size,
        mimeType: media.mimeType,
        label: file.name,
      };
      setMediaItems((prev) => [...prev, newMedia]);
      flash('Added ' + type);
    } catch (err) {
      flash('Failed to save: ' + (err instanceof Error ? err.message : 'Unknown error'), false);
    } finally {
      pendingKeys.current.delete(progressKey);
      setUploadProgress((prev) => {
        const next = { ...prev };
        delete next[progressKey];
        return next;
      });
      setBusy(pendingKeys.current.size > 0);
    }
  };

  const handleAddText = () => {
    const text = prompt('Enter your motivation text:');
    if (text?.trim()) {
      const newMedia: KickStarterMedia = {
        id: crypto.randomUUID(),
        type: 'text',
        storageKey: `text_${crypto.randomUUID()}`,
        data: text.trim(),
        label: 'Text',
      };
      setMediaItems((prev) => [...prev, newMedia]);
      flash('Added text');
    }
  };

  const removeMedia = (id: string) => {
    const item = mediaItems.find((m) => m.id === id);
    setMediaItems((prev) => prev.filter((m) => m.id !== id));
    // Files picked during this session are discarded with the item;
    // original files are only deleted on save (see handleSave).
    if (item && addedStorageKeys.current.has(item.storageKey)) {
      addedStorageKeys.current.delete(item.storageKey);
      void deleteMedia(item.storageKey).catch(() => undefined);
    }
  };

  const isDirty = () =>
    addedStorageKeys.current.size > 0 ||
    initialMedia.some((initial) => !mediaItems.some((item) => item.id === initial.id));

  const handleModalClose = () => {
    if (busy) return;
    if (isDirty()) {
      flash('Unsaved media — tap Cancel to discard it.', false);
      return;
    }
    onClose();
  };

  const handleCancel = async () => {
    setBusy(true);
    await Promise.allSettled(Array.from(addedStorageKeys.current, (key) => deleteMedia(key)));
    addedStorageKeys.current.clear();
    setMediaItems(initialMedia);
    onClose();
    setBusy(false);
  };

  const handleSave = async () => {
    if (busy) return;
    if (mediaItems.length === 0) {
      flash('Add at least one media item', false);
      return;
    }
    setBusy(true);
    const removedMedia = initialMedia.filter(
      (initial) => initial.type !== 'text' && initial.storageKey && !mediaItems.some((item) => item.storageKey === initial.storageKey),
    );
    // Commit metadata FIRST; only then delete files removed in this edit.
    // (Deleting first could strand the saved source referencing gone files
    // if the app died between cleanup and onSave.)
    onSave(mediaItems);
    addedStorageKeys.current.clear();
    setBusy(false);
    if (removedMedia.length > 0) {
      void Promise.allSettled(removedMedia.map((media) => deleteMedia(media.storageKey))).then((results) => {
        if (results.some((result) => result.status === 'rejected')) {
          console.warn('[Evolve] removed Kick Starter files could not be cleaned up');
        }
      });
    }
  };

  return (
    <Modal open={open} onClose={handleModalClose} title={isEditing ? 'Edit Source ' + sourceIndex : 'Add Source ' + sourceIndex}>
      <div className='flex flex-col gap-5'>
        {msg && (
          <div className='card animate-fade text-sm mb-3' style={{ borderColor: msg.ok ? 'var(--brand)' : 'var(--danger)' }}>
            {msg.text}
          </div>
        )}
        <div className='flex flex-col gap-3'>
          <div className='card p-3'>
            <p className='font-medium mb-2'>Media Items</p>
            <div className='flex flex-wrap gap-2 mb-3'>
              <button className='btn btn-ghost text-sm' onClick={() => void handleAddMedia('image')} disabled={busy}>
                <Icon name='image' className='h-3 w-3' /> Image
              </button>
              <button className='btn btn-ghost text-sm' onClick={() => void handleAddMedia('audio')} disabled={busy}>
                <Icon name='music' className='h-3 w-3' /> Audio
              </button>
              <button className='btn btn-ghost text-sm' onClick={() => void handleAddMedia('video')} disabled={busy}>
                <Icon name='video' className='h-3 w-3' /> Video
              </button>
              <button className='btn btn-ghost text-sm' onClick={handleAddText} disabled={busy}>
                <Icon name='flame' className='h-3 w-3' /> Text
              </button>
            </div>
            {Object.entries(uploadProgress).map(([key, upload]) => (
              <div key={key} className='flex items-center gap-2 p-2' style={{ background: 'var(--control)', borderRadius: 'var(--r-md)' }}>
                <span className='text-sm flex-1 truncate'>Saving {upload.label}</span>
                <div className='w-24 h-2 rounded-full overflow-hidden' style={{ background: 'var(--border)' }}>
                  <div className='h-full transition-all duration-150' style={{ width: upload.progress + '%', background: 'var(--brand)' }} />
                </div>
                <span className='text-xs'>{upload.progress}%</span>
              </div>
            ))}
            {mediaItems.length > 0 ? (
              <div className='flex flex-col gap-2'>
                {mediaItems.map((media) => (
                  <div key={media.id} className='flex items-center gap-2 p-2' style={{ background: 'var(--control)', borderRadius: 'var(--r-md)' }}>
                    <span style={{ color: 'var(--brand)' }}>
                      <Icon name={media.type === 'text' ? 'flame' : media.type === 'audio' ? 'music' : media.type} className='h-4 w-4' />
                    </span>
                    <span className='text-sm flex-1 truncate'>{media.label}</span>
                    <button className='btn btn-ghost !px-2' onClick={() => removeMedia(media.id)} aria-label='Remove'>
                      <Icon name='close' className='h-3 w-3' />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className='muted text-sm'>No media added yet.</p>
            )}
          </div>
          <div className='flex gap-2'>
            <button className='btn btn-ghost flex-1' onClick={() => void handleCancel()} disabled={busy}>Cancel</button>
            <button className='btn btn-primary flex-1' onClick={handleSave} disabled={busy}>
              {isEditing ? 'Save changes' : 'Add source'}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
