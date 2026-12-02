import { useRef, useState } from 'react';
import {
  Check,
  Image as ImageIcon,
  Loader2,
  Plus,
  Upload,
  X,
  Youtube,
} from 'lucide-react';
import { uploadRecipeImage } from '../services/api';
import type { Recipe, RecipeInput, TagStat } from '../types/recipe';
import { extractYouTubeId } from '../utils/scaling';
import { RecipeImage } from './RecipeImage';
import { StarRating } from './StarRating';

interface RecipeFormModalProps {
  initialRecipe?: Recipe | null;
  availableTags: TagStat[];
  onSave: (input: RecipeInput, existingId?: number) => Promise<void>;
  onClose: () => void;
}

export function RecipeFormModal({
  initialRecipe,
  availableTags,
  onSave,
  onClose,
}: RecipeFormModalProps) {
  const isEditing = Boolean(initialRecipe);

  const [title, setTitle] = useState(initialRecipe?.title ?? '');
  const [imageUrl, setImageUrl] = useState(initialRecipe?.imageUrl ?? '');
  const [description, setDescription] = useState(initialRecipe?.description ?? '');
  const [servings, setServings] = useState(initialRecipe?.servings ?? '');
  const [prepTime, setPrepTime] = useState(initialRecipe?.prepTime ?? '');
  const [source, setSource] = useState(initialRecipe?.source ?? '');
  const [sourceUrl, setSourceUrl] = useState(initialRecipe?.sourceUrl ?? '');
  const [rating, setRating] = useState<number>(initialRecipe?.rating ?? 0);
  const [youtubeUrl, setYoutubeUrl] = useState(initialRecipe?.youtubeUrl ?? '');
  const [ingredientsText, setIngredientsText] = useState(
    (initialRecipe?.ingredients ?? []).join('\n')
  );
  const [instructionsText, setInstructionsText] = useState(
    (initialRecipe?.instructions ?? []).join('\n')
  );
  const [notes, setNotes] = useState(initialRecipe?.notes ?? '');
  const [selectedTags, setSelectedTags] = useState<string[]>(initialRecipe?.tags ?? []);
  const [newTagInput, setNewTagInput] = useState('');

  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const photoInputRef = useRef<HTMLInputElement>(null);

  const handlePhotoUpload = async (file: File | null) => {
    if (!file) return;
    setUploadingPhoto(true);
    setFormError(null);
    try {
      const uploadedUrl = await uploadRecipeImage(file);
      setImageUrl(uploadedUrl);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Nem sikerült feltölteni a képet.');
    } finally {
      setUploadingPhoto(false);
      if (photoInputRef.current) photoInputRef.current.value = '';
    }
  };

  const toggleTag = (tagName: string) => {
    setSelectedTags((prev) =>
      prev.some((t) => t.toLowerCase() === tagName.toLowerCase())
        ? prev.filter((t) => t.toLowerCase() !== tagName.toLowerCase())
        : [...prev, tagName]
    );
  };

  const handleAddCustomTag = () => {
    const clean = newTagInput.trim();
    if (!clean) return;
    if (!selectedTags.some((t) => t.toLowerCase() === clean.toLowerCase())) {
      setSelectedTags((prev) => [...prev, clean]);
    }
    setNewTagInput('');
  };

  const allTagOptions = Array.from(
    new Set([...availableTags.map((t) => t.name), ...selectedTags])
  ).sort((a, b) => a.localeCompare(b, 'hu'));

  const detectedYouTubeId = extractYouTubeId(youtubeUrl);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setFormError('A recept címe kötelező.');
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const payload: RecipeInput = {
        title: title.trim(),
        imageUrl: imageUrl.trim(),
        description: description.trim(),
        servings: servings.trim(),
        prepTime: prepTime.trim(),
        source: source.trim(),
        sourceUrl: sourceUrl.trim(),
        rating,
        youtubeUrl: youtubeUrl.trim(),
        ingredients: ingredientsText
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean),
        instructions: instructionsText
          .split('\n')
          .map((l) => l.replace(/^\d+[.)]\s*/, '').trim())
          .filter(Boolean),
        notes: notes.trim(),
        tags: selectedTags,
      };
      await onSave(payload, initialRecipe?.id);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Nem sikerült elmenteni a receptet.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-5 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="recipe-form-title"
    >
      <div className="flex flex-col w-full max-w-4xl max-h-[94vh] bg-white rounded-2xl border border-[#E5E8E6] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-[#E5E8E6]">
          <div className="flex items-baseline gap-2.5">
            <h2 id="recipe-form-title" className="font-display text-xl font-semibold text-[#141715]">
              {isEditing ? 'Recept módosítása' : 'Új recept hozzáadása'}
            </h2>
            {isEditing && initialRecipe && (
              <span className="text-xs font-mono tabular-nums text-[#646D68]">
                v{initialRecipe.version} → v{initialRecipe.version + 1}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-[#646D68] hover:text-[#141715] rounded-lg hover:bg-[#F2F4F3] transition-colors"
            aria-label="Bezárás"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-6 py-6 space-y-7">
          {/* Basic Info & Photo */}
          <div className="grid grid-cols-1 md:grid-cols-[1fr_240px] gap-6 items-start">
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#37413C] mb-1.5">
                  Recept címe *
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="pl. Tejfölös csirkepaprikás házi nokedlivel"
                  className="w-full h-10 px-3.5 text-sm border border-[#D4DBD7] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1F5E4B]/25 focus:border-[#1F5E4B]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#37413C] mb-1.5">
                  Rövid leírás
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Egy rövid bemutató az ételről, ízvilágáról..."
                  className="w-full p-3 text-sm border border-[#D4DBD7] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1F5E4B]/25 focus:border-[#1F5E4B]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#37413C] mb-1.5">
                    Adag
                  </label>
                  <input
                    type="text"
                    value={servings}
                    onChange={(e) => setServings(e.target.value)}
                    placeholder="pl. 4 adag"
                    className="w-full h-10 px-3 text-sm border border-[#D4DBD7] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1F5E4B]/25 focus:border-[#1F5E4B]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#37413C] mb-1.5">
                    Elkészítési idő
                  </label>
                  <input
                    type="text"
                    value={prepTime}
                    onChange={(e) => setPrepTime(e.target.value)}
                    placeholder="pl. 45 perc"
                    className="w-full h-10 px-3 text-sm border border-[#D4DBD7] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1F5E4B]/25 focus:border-[#1F5E4B]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#37413C] mb-1.5">
                    Értékelés (1–5)
                  </label>
                  <div className="h-10 px-3 flex items-center border border-[#D4DBD7] rounded-lg bg-[#FAFAFA]">
                    <StarRating value={rating} onChange={setRating} size="md" showNumeric />
                  </div>
                </div>
              </div>
            </div>

            {/* Photo Upload / URL Preview */}
            <div className="space-y-2.5">
              <label className="block text-xs font-semibold text-[#37413C]">Fénykép</label>
              <div className="relative aspect-[4/3] w-full rounded-xl overflow-hidden border border-[#D4DBD7] bg-[#EEF2EF]">
                <RecipeImage
                  src={imageUrl}
                  alt={title || 'Előnézet'}
                  className="w-full h-full object-cover"
                />
                {imageUrl && (
                  <button
                    type="button"
                    onClick={() => setImageUrl('')}
                    className="absolute top-2 right-2 p-1.5 rounded-md bg-black/65 text-white hover:bg-black/85 transition-colors"
                    title="Kép eltávolítása"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <input
                ref={photoInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                onChange={(e) => handlePhotoUpload(e.target.files?.[0] ?? null)}
                className="hidden"
              />

              <button
                type="button"
                disabled={uploadingPhoto}
                onClick={() => photoInputRef.current?.click()}
                className="w-full inline-flex items-center justify-center gap-2 h-9 px-3 text-xs font-medium text-[#141715] bg-[#F2F4F3] hover:bg-[#E5E8E6] rounded-lg transition-colors"
              >
                {uploadingPhoto ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Feltöltés...
                  </>
                ) : (
                  <>
                    <Upload className="w-3.5 h-3.5" />
                    Kép feltöltése gépről
                  </>
                )}
              </button>

              <div className="relative">
                <ImageIcon className="w-3.5 h-3.5 text-[#7A847E] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={imageUrl}
                  onChange={(e) => setImageUrl(e.target.value)}
                  placeholder="vagy kép URL..."
                  className="w-full h-8 pl-8 pr-2.5 text-xs border border-[#D4DBD7] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1F5E4B]/25 focus:border-[#1F5E4B]"
                />
              </div>
            </div>
          </div>

          {/* Source, Source URL, YouTube URL */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#37413C] mb-1.5">
                Recept forrás / Szerző
              </label>
              <input
                type="text"
                value={source}
                onChange={(e) => setSource(e.target.value)}
                placeholder="pl. Nagymama füzete, Street Kitchen"
                className="w-full h-10 px-3 text-sm border border-[#D4DBD7] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1F5E4B]/25 focus:border-[#1F5E4B]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#37413C] mb-1.5">
                Recept forrás URL
              </label>
              <input
                type="url"
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                placeholder="https://..."
                className="w-full h-10 px-3 text-sm border border-[#D4DBD7] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1F5E4B]/25 focus:border-[#1F5E4B]"
              />
            </div>

            <div>
              <label className="flex items-center justify-between text-xs font-semibold text-[#37413C] mb-1.5">
                <span className="inline-flex items-center gap-1.5">
                  <Youtube className="w-3.5 h-3.5 text-[#DC2626]" />
                  YouTube videó URL
                </span>
                {detectedYouTubeId && (
                  <span className="text-[11px] font-medium text-[#1F5E4B]">Videó felismerve</span>
                )}
              </label>
              <input
                type="url"
                value={youtubeUrl}
                onChange={(e) => setYoutubeUrl(e.target.value)}
                placeholder="https://youtube.com/watch?v=..."
                className="w-full h-10 px-3 text-sm border border-[#D4DBD7] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1F5E4B]/25 focus:border-[#1F5E4B]"
              />
            </div>
          </div>

          {/* Selectable & Editable Tags */}
          <div className="space-y-3">
            <label className="block text-xs font-semibold text-[#37413C]">
              Címkék (válassz a meglévőkből vagy adj hozzá újat)
            </label>

            <div className="flex flex-wrap gap-2">
              {allTagOptions.map((tagName) => {
                const active = selectedTags.some(
                  (t) => t.toLowerCase() === tagName.toLowerCase()
                );
                return (
                  <button
                    key={tagName}
                    type="button"
                    onClick={() => toggleTag(tagName)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#1F5E4B] text-white border-[#1F5E4B]'
                        : 'bg-white text-[#4B5550] border-[#D4DBD7] hover:border-[#1F5E4B] hover:text-[#141715]'
                    }`}
                  >
                    {active && <Check className="w-3 h-3" strokeWidth={2.5} />}
                    {tagName}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2 max-w-sm">
              <input
                type="text"
                value={newTagInput}
                onChange={(e) => setNewTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddCustomTag();
                  }
                }}
                placeholder="Új címke neve (pl. Gluténmentes)..."
                className="flex-1 h-9 px-3 text-xs border border-[#D4DBD7] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1F5E4B]/25 focus:border-[#1F5E4B]"
              />
              <button
                type="button"
                onClick={handleAddCustomTag}
                className="inline-flex items-center gap-1 h-9 px-3 text-xs font-medium text-[#1F5E4B] bg-[#ECF5F1] hover:bg-[#DCECE5] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Hozzáadás
              </button>
            </div>
          </div>

          {/* Ingredients & Instructions */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <label className="block text-xs font-semibold text-[#37413C] mb-1">
                Hozzávalók (soronként egy tétel)
              </label>
              <p className="text-[11px] text-[#646D68] mb-2">
                Kezdd a mennyiséggel (pl. „500 g liszt”, „1,5 dl tej”) az automatikus méretezéshez.
                Alcsoporthoz használj kettőspontot (pl. „A mártáshoz:”).
              </p>
              <textarea
                rows={10}
                value={ingredientsText}
                onChange={(e) => setIngredientsText(e.target.value)}
                placeholder={'500 g finomliszt\n2,5 dl langyos tej\n1 tk só'}
                className="w-full p-3 text-sm font-mono leading-relaxed border border-[#D4DBD7] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1F5E4B]/25 focus:border-[#1F5E4B]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#37413C] mb-1">
                Utasítások (soronként egy lépés)
              </label>
              <p className="text-[11px] text-[#646D68] mb-2">
                Minden új sor automatikusan számozott lépésként jelenik meg a receptnézetben.
              </p>
              <textarea
                rows={10}
                value={instructionsText}
                onChange={(e) => setInstructionsText(e.target.value)}
                placeholder={
                  'Melegítsd elő a sütőt 180 °C-ra.\nKeverd össze a száraz hozzávalókat egy nagy tálban.'
                }
                className="w-full p-3 text-sm leading-relaxed border border-[#D4DBD7] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1F5E4B]/25 focus:border-[#1F5E4B]"
              />
            </div>
          </div>

          {/* Notes */}
          <div>
            <label className="block text-xs font-semibold text-[#37413C] mb-1.5">
              Megjegyzések, tippek
            </label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Tárolási javaslat, helyettesíthető alapanyagok, személyes tapasztalatok..."
              className="w-full p-3 text-sm border border-[#D4DBD7] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1F5E4B]/25 focus:border-[#1F5E4B]"
            />
          </div>

          {formError && (
            <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#B91C1C]">
              {formError}
            </div>
          )}

          {/* Footer Submit Bar */}
          <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#E5E8E6]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 text-xs font-medium text-[#4B5550] bg-[#F2F4F3] hover:bg-[#E5E8E6] rounded-lg transition-colors whitespace-nowrap"
            >
              Mégse
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#1F5E4B] hover:bg-[#174839] rounded-lg transition-colors disabled:opacity-60 whitespace-nowrap"
            >
              {saving ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Mentés...
                </>
              ) : isEditing ? (
                'Módosítások mentése'
              ) : (
                'Recept mentése'
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
