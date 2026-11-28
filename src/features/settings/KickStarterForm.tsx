import { useState, useCallback } from 'react';
import { Modal } from '../../components/ui';
import { Icon } from '../../components/ui';
import { saveMedia } from '../../lib/kickstarter-storage';
import type { KickStarterMedia, KickStarterMediaType } from '../../types';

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
  initialMedia = [],
  isEditing,
}: KickStarterFormProps) {
  const [mediaItems, setMediaItems] = useState<import('../../types').KickStarterMedia[]>(initialMedia);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [uploadProgress, setUploadProgress] = useState<Record<string, number>>({});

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

    // Show progress for large files
    if (file.size > 1024 * 1024) {
      setUploadProgress(prev => ({ ...prev, [file.name]: 0 }));
    }

    try {
      const media = await saveMedia(file);
      const newMedia = {
        id: crypto.randomUUID?.() ?? 'm_' + Date.now() + '_' + Math.random().toString(36).slice(2, 9),
        type,
        storageKey: media.storageKey,
        size: media.size,
        mimeType: media.mimeType,
        label: file.name,
      };
      setMediaItems((prev) => [...prev, newMedia]);
      setUploadProgress(prev => {
        const next = { ...prev };
        delete next[file.name];
        return next;
      });
      flash('Added ' + type);
    } catch (err) {
      setUploadProgress(prev => {
        const next = { ...prev };
        delete next[file.name];
        return next;
      });
      flash('Failed to save: ' + (err instanceof Error ? err.message : 'Unknown error'), false);
    }
  };

  const handleAddText = () => {
    const text = prompt('Enter your motivation text:');
    if (text?.trim()) {
      const newMedia = {
        id: crypto.randomUUID?.() ?? 'm_' + Date.now() + '_' + Math.random().toString(36).slice(2, 9),
        type: 'text' as const,
        storageKey: 'text_' + Date.now(),
        data: text.trim(),
        label: 'Text',
      };
      setMediaItems((prev) => [...prev, newMedia]);
      flash('Added text');
    }
  };

  const removeMedia = (id: string) => {
    setMediaItems((prev) => prev.filter((m) => m.id !== id));
  };

  const handleSave = () => {
    if (mediaItems.length === 0) {
      flash('Add at least one media item', false);
      return;
    }
    onSave(mediaItems);
  };

  return (
    <Modal open={open} onClose={onClose} title={isEditing ? 'Edit Source ' + sourceIndex : 'Add Source ' + sourceIndex}>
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
              <button className='btn btn-ghost text-sm' onClick={() => handleAddMedia('image')}>
                <Icon name='image' className='h-3 w-3' /> Image
              </button>
              <button className='btn btn-ghost text-sm' onClick={() => handleAddMedia('audio')}>
                <Icon name='music' className='h-3 w-3' /> Audio
              </button>
              <button className='btn btn-ghost text-sm' onClick={() => handleAddMedia('video')}>
                <Icon name='video' className='h-3 w-3' /> Video
              </button>
              <button className='btn btn-ghost text-sm' onClick={handleAddText}>
                <Icon name='flame' className='h-3 w-3' /> Text
              </button>
            </div>
            {mediaItems.length > 0 ? (
              <div className='flex flex-col gap-2'>
                {mediaItems.map((media) => (
                  <div key={media.id} className='flex items-center gap-2 p-2' style={{ background: 'var(--control)', borderRadius: 'var(--r-md)' }}>
                    <span style={{ color: 'var(--brand)' }}>
                      <Icon name={media.type === 'text' ? 'flame' : media.type} className='h-4 w-4' />
                    </span>
                    <span className='text-sm flex-1 truncate'>{media.label}</span>
                    {media.label && uploadProgress[media.label] !== undefined && (
                      <div className='w-24 h-2 bg-gray-200 rounded-full overflow-hidden'>
                        <div className='bg-brand h-full transition-all duration-300' style={{ width: uploadProgress[media.label] + '%' }} />
                      </div>
                    )}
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
            <button className='btn btn-ghost flex-1' onClick={onClose}>Cancel</button>
            <button className='btn btn-primary flex-1' onClick={handleSave}>
              {isEditing ? 'Save changes' : 'Add source'}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
