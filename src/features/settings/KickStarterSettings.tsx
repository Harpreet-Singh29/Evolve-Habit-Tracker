import { useState, useCallback } from 'react';
import { useStore } from '../../store/useStore';
import { isNative } from '../../lib/platform';
import { deleteMedia } from '../../lib/kickstarter-storage';
import { Icon } from '../../components/ui';
import { KickStarterForm } from './KickStarterForm';
import type { KickStarterMedia } from '../../types';

export function KickStarterSettings() {
  const isNativePlatform = isNative();
  
  const kickStarters = useStore((s) => s.kickStarters);
  const addKickStarter = useStore((s) => s.addKickStarter);
  const updateKickStarter = useStore((s) => s.updateKickStarter);
  const deleteKickStarter = useStore((s) => s.deleteKickStarter);

  const [formOpen, setFormOpen] = useState(false);
  const [formSession, setFormSession] = useState(0);
  const [editingSourceId, setEditingSourceId] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const flash = useCallback((text: string, ok = true) => {
    setMsg({ text, ok });
    setTimeout(() => setMsg(null), 3000);
  }, []);

  const closeForm = useCallback(() => {
    setFormOpen(false);
    setEditingSourceId(null);
  }, []);

  const openNewSource = useCallback(() => {
    setEditingSourceId(null);
    setFormSession((session) => session + 1);
    setFormOpen(true);
  }, []);

  const openEditSource = useCallback((source: { id: string }) => {
    setEditingSourceId(source.id);
    setFormSession((session) => session + 1);
    setFormOpen(true);
  }, []);

  const handleSave = useCallback((media: KickStarterMedia[]) => {
    const sourceIndex = editingSourceId 
      ? kickStarters.findIndex(s => s.id === editingSourceId) + 1
      : kickStarters.length + 1;
    const name = `Source ${sourceIndex}`;
    const payload = { name, media };
    if (editingSourceId) {
      updateKickStarter(editingSourceId, payload);
      flash('Source updated');
    } else {
      addKickStarter(payload);
      flash('Source added');
    }
    closeForm();
  }, [editingSourceId, kickStarters, addKickStarter, updateKickStarter, flash, closeForm]);

  const handleDelete = useCallback((id: string) => {
    if (confirm('Delete this motivation source?')) {
      const source = kickStarters.find((item) => item.id === id);
      deleteKickStarter(id);
      if (source) {
        void Promise.allSettled(
          source.media
            .filter((media) => media.type !== 'text' && media.storageKey)
            .map((media) => deleteMedia(media.storageKey)),
        ).then((results) => {
          if (results.some((result) => result.status === 'rejected')) {
            flash('Source deleted, but some media files could not be removed.', false);
          }
        });
      }
      flash('Source deleted');
    }
  }, [kickStarters, deleteKickStarter, flash]);

  if (!isNativePlatform) return null;

  const editingSource = editingSourceId ? kickStarters.find(s => s.id === editingSourceId) : null;
  const sourceIndex = editingSourceId 
    ? kickStarters.findIndex(s => s.id === editingSourceId) + 1
    : kickStarters.length + 1;

  return (
    <section className="card">
      <h2 className="mb-3 font-semibold flex items-center justify-between">
        <span>Kick Starter</span>
        <button className="btn btn-primary text-sm" onClick={openNewSource}>
          <Icon name="plus" className="h-4 w-4" /> Add Source
        </button>
      </h2>

      {msg && (
        <div className="card animate-fade text-sm mb-4" style={{ borderColor: msg.ok ? 'var(--brand)' : 'var(--danger)' }}>
          {msg.text}
        </div>
      )}

      {kickStarters.length > 0 ? (
        <div className={`flex flex-col gap-3 ${kickStarters.length > 2 ? 'max-h-64 overflow-y-auto pr-1' : ''}`}>
          {kickStarters.map((source, index) => (
            <div key={source.id} className="card p-3 flex flex-col gap-2" style={{ borderColor: 'var(--border)' }}>
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-medium">Source {index + 1}</p>
                  <p className="muted text-xs">
                    {source.media.length} item{source.media.length !== 1 ? 's' : ''} · 
                    {source.media.map((m) => m.type).join(', ')}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button className="btn btn-ghost text-sm" onClick={() => openEditSource(source)}>
                    <Icon name="edit" className="h-4 w-4" /> Edit
                  </button>
                  <button 
                    className="btn btn-ghost text-sm" 
                    style={{ color: 'var(--danger)' }}
                    onClick={() => handleDelete(source.id)}
                  >
                    <Icon name="trash" className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {source.media.map((media) => (
                  <span key={media.id} className="tap px-2 py-1 text-xs rounded" style={{ background: 'var(--control)' }}>
                    <Icon name={media.type === 'text' ? 'flame' : media.type === 'audio' ? 'music' : media.type} className="h-3 w-3 inline-block mr-1" />
                    {media.label}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="card p-8 text-center">
          <Icon name="flame" className="h-8 w-8 muted mx-auto mb-2" />
          <p className="muted">No motivation sources yet.</p>
          <button className="btn btn-primary mt-3" onClick={openNewSource}>
            <Icon name="plus" /> Add your first source
          </button>
        </div>
      )}

      <KickStarterForm
        key={formSession}
        open={formOpen}
        onClose={closeForm}
        onSave={handleSave}
        sourceIndex={sourceIndex}
        initialMedia={editingSource?.media}
        isEditing={!!editingSourceId}
      />
    </section>
  );
}