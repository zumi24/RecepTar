import { useState } from 'react';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import type { TagStat } from '../types/recipe';

interface TagManagerViewProps {
  tags: TagStat[];
  onCreateTag: (name: string) => Promise<void>;
  onRenameTag: (id: number, name: string) => Promise<void>;
  onDeleteTag: (id: number) => Promise<void>;
  onSelectTagFilter: (tagName: string) => void;
}

export function TagManagerView({
  tags,
  onCreateTag,
  onRenameTag,
  onDeleteTag,
  onSelectTagFilter,
}: TagManagerViewProps) {
  const [newTagName, setNewTagName] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingName, setEditingName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTagName.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await onCreateTag(newTagName.trim());
      setNewTagName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nem sikerült létrehozni a címkét.');
    } finally {
      setBusy(false);
    }
  };

  const handleRenameSubmit = async (id: number) => {
    if (!editingName.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await onRenameTag(id, editingName.trim());
      setEditingId(null);
      setEditingName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nem sikerült átnevezni a címkét.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: number) => {
    setBusy(true);
    setError(null);
    try {
      await onDeleteTag(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nem sikerült törölni a címkét.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6 pb-16">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#141715]">Címkék kezelése</h1>
        <p className="mt-1 text-sm text-[#5C645F]">
          Hozz létre új címkéket, nevezd át vagy töröld a meglévőket. Ha egy címkét egy már létező
          nevére nevezel át, a program automatikusan összevonja őket.
        </p>
      </div>

      {/* Add Tag Form */}
      <form
        onSubmit={handleCreate}
        className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 p-4 bg-white border border-[#E5E8E6] rounded-xl"
      >
        <input
          type="text"
          value={newTagName}
          onChange={(e) => setNewTagName(e.target.value)}
          placeholder="Új címke neve (pl. Szezonális, Bogrács, Karácsony)..."
          className="flex-1 h-10 px-3.5 text-sm border border-[#D4DBD7] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1F5E4B]/25 focus:border-[#1F5E4B]"
        />
        <button
          type="submit"
          disabled={busy || !newTagName.trim()}
          className="inline-flex items-center justify-center gap-2 h-10 px-4 text-xs font-semibold text-white bg-[#1F5E4B] hover:bg-[#174839] rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Új címke hozzáadása
        </button>
      </form>

      {error && (
        <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#B91C1C]">
          {error}
        </div>
      )}

      {/* Tag List Table */}
      <div className="bg-white border border-[#E5E8E6] rounded-xl overflow-hidden">
        <div className="grid grid-cols-[1fr_100px_110px] px-5 py-3 text-xs font-semibold text-[#646D68] border-b border-[#ECEFED] bg-[#FAFAFA]">
          <span>Címke neve</span>
          <span className="text-right">Receptek</span>
          <span className="text-right">Műveletek</span>
        </div>

        {tags.length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-[#646D68]">
            Még nincs egyetlen címke sem. Hozz létre egyet fent!
          </div>
        ) : (
          <ul className="divide-y divide-[#F0F2F0]">
            {tags.map((tag) => {
              const isEditing = editingId === tag.id;
              return (
                <li
                  key={tag.id}
                  className="grid grid-cols-[1fr_100px_110px] items-center px-5 py-3 hover:bg-[#FAFBFB] transition-colors"
                >
                  <div className="min-w-0 pr-3">
                    {isEditing ? (
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={editingName}
                          autoFocus
                          onChange={(e) => setEditingName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleRenameSubmit(tag.id);
                            if (e.key === 'Escape') setEditingId(null);
                          }}
                          className="h-8 px-2.5 text-sm border border-[#1F5E4B] rounded-md w-full max-w-[240px] focus:outline-none focus:ring-2 focus:ring-[#1F5E4B]/20"
                        />
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleRenameSubmit(tag.id)}
                          className="p-1.5 text-white bg-[#1F5E4B] hover:bg-[#174839] rounded-md"
                          title="Mentés"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="p-1.5 text-[#646D68] hover:bg-[#ECEFED] rounded-md"
                          title="Mégse"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onSelectTagFilter(tag.name)}
                        className="text-sm font-medium text-[#141715] hover:text-[#1F5E4B] hover:underline truncate text-left"
                      >
                        {tag.name}
                      </button>
                    )}
                  </div>

                  <div className="text-right font-mono tabular-nums text-xs text-[#5C645F]">
                    {tag.count} db
                  </div>

                  <div className="flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setEditingId(tag.id);
                        setEditingName(tag.name);
                      }}
                      className="p-1.5 text-[#5C645F] hover:text-[#141715] hover:bg-[#ECEFED] rounded-md transition-colors"
                      title="Átnevezés"
                      aria-label={`${tag.name} átnevezése`}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleDelete(tag.id)}
                      className="p-1.5 text-[#646D68] hover:text-[#DC2626] hover:bg-[#FEF2F2] rounded-md transition-colors"
                      title="Törlés"
                      aria-label={`${tag.name} törlése`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
