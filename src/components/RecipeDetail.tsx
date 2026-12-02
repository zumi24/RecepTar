import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Clock,
  ExternalLink,
  Minus,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Trash2,
  Users,
} from 'lucide-react';
import type { Recipe } from '../types/recipe';
import {
  extractYouTubeId,
  formatScaledAmount,
  formatScaledServings,
  getSafeExternalUrl,
  scaleIngredientLine,
} from '../utils/scaling';
import { PrintModal } from './PrintModal';
import { RecipeImage } from './RecipeImage';
import { StarRating } from './StarRating';

interface RecipeDetailProps {
  recipe: Recipe;
  onBack: () => void;
  onEdit: (recipe: Recipe) => void;
  onDelete: (id: number) => Promise<void>;
  onRate: (id: number, rating: number) => Promise<void>;
  onTagClick: (tag: string) => void;
}

const PRESET_SCALES = [0.5, 1, 1.5, 2, 3, 4];

export function RecipeDetail({
  recipe,
  onBack,
  onEdit,
  onDelete,
  onRate,
  onTagClick,
}: RecipeDetailProps) {
  const [multiplier, setMultiplier] = useState<number>(1);
  const [customScaleInput, setCustomScaleInput] = useState<string>('1');
  const [checkedIngredients, setCheckedIngredients] = useState<Set<number>>(new Set());
  const [completedSteps, setCompletedSteps] = useState<Set<number>>(new Set());
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setMultiplier(1);
    setCustomScaleInput('1');
    setCheckedIngredients(new Set());
    setCompletedSteps(new Set());
    setShowDeleteConfirm(false);
  }, [recipe.id]);

  const applyMultiplier = (next: number) => {
    const clamped = Math.max(0.25, Math.min(20, Math.round(next * 100) / 100));
    setMultiplier(clamped);
    setCustomScaleInput(String(clamped).replace('.', ','));
  };

  const handleCustomScaleChange = (val: string) => {
    setCustomScaleInput(val);
    const parsed = parseFloat(val.replace(',', '.'));
    if (Number.isFinite(parsed) && parsed >= 0.1 && parsed <= 50) {
      setMultiplier(parsed);
    }
  };

  const toggleIngredient = (idx: number) => {
    setCheckedIngredients((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const toggleStep = (idx: number) => {
    setCompletedSteps((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const handleConfirmDelete = async () => {
    setDeleting(true);
    try {
      await onDelete(recipe.id);
    } finally {
      setDeleting(false);
    }
  };

  const youtubeId = extractYouTubeId(recipe.youtubeUrl);
  const safeSourceUrl = getSafeExternalUrl(recipe.sourceUrl);
  const scaledServings = formatScaledServings(recipe.servings, multiplier);

  return (
    <>
    <div className="no-print max-w-5xl mx-auto pb-16">
      {/* Action Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-5 mb-6 border-b border-[#E5E8E6]">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm font-medium text-[#4B5550] hover:text-[#141715] transition-colors whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-4 h-4" />
          Vissza a receptekhez
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowPrintModal(true)}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[#141715] bg-white border border-[#DCDFE0] hover:border-[#BFC7C3] hover:bg-[#F7F8F7] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5" />
            Nyomtatás
          </button>

          <button
            type="button"
            onClick={() => onEdit(recipe)}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[#141715] bg-white border border-[#DCDFE0] hover:border-[#BFC7C3] hover:bg-[#F7F8F7] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Pencil className="w-3.5 h-3.5" />
            Módosítás
          </button>

          <button
            type="button"
            onClick={() => setShowDeleteConfirm(true)}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[#B91C1C] bg-white border border-[#E5E8E6] hover:border-[#FCA5A5] hover:bg-[#FEF2F2] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Törlés
          </button>
        </div>
      </div>

      {/* Hero Split Section */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.15fr_1fr] gap-8 items-stretch mb-10">
        <div className="rounded-2xl overflow-hidden border border-[#E5E8E6] bg-[#EEF2EF] min-h-[260px] lg:min-h-[340px]">
          <RecipeImage
            src={recipe.imageUrl}
            alt={recipe.title}
            className="w-full h-full object-cover"
          />
        </div>

        <div className="flex flex-col justify-between bg-white border border-[#E5E8E6] rounded-2xl p-6 sm:p-7">
          <div>
            {recipe.tags.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-[#1F5E4B] mb-3">
                {recipe.tags.map((tag, idx) => (
                  <span key={tag} className="inline-flex items-center gap-2">
                    {idx > 0 && (
                      <span className="text-[#CBD2CE]" aria-hidden="true">
                        ·
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => onTagClick(tag)}
                      className="hover:underline focus-visible:outline-none focus-visible:underline"
                    >
                      {tag}
                    </button>
                  </span>
                ))}
              </div>
            )}

            <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#141715] leading-tight">
              {recipe.title}
            </h1>

            {recipe.description && (
              <p className="mt-3 text-[15px] leading-relaxed text-[#4B5550]">
                {recipe.description}
              </p>
            )}
          </div>

          <div className="mt-6 pt-5 border-t border-[#ECEFED] space-y-4">
            {/* Rating row */}
            <div className="flex items-center justify-between gap-4">
              <span className="text-xs font-medium text-[#646D68]">Értékelés</span>
              <StarRating
                value={recipe.rating}
                onChange={(nextRating) => onRate(recipe.id, nextRating)}
                size="md"
                showNumeric
              />
            </div>

            {/* Metadata grid */}
            <div className="grid grid-cols-2 gap-4 pt-2 border-t border-[#F2F4F2]">
              <div>
                <div className="flex items-center gap-1.5 text-xs text-[#646D68]">
                  <Clock className="w-3.5 h-3.5" />
                  Elkészítési idő
                </div>
                <div className="mt-1 text-sm font-medium text-[#141715] tabular-nums">
                  {recipe.prepTime || 'Nincs megadva'}
                </div>
              </div>

              <div>
                <div className="flex items-center gap-1.5 text-xs text-[#646D68]">
                  <Users className="w-3.5 h-3.5" />
                  Adag
                </div>
                <div className="mt-1 text-sm font-medium text-[#141715] tabular-nums">
                  {scaledServings || 'Nincs megadva'}
                  {Math.abs(multiplier - 1) > 0.001 && (
                    <span className="ml-1.5 text-xs font-mono text-[#1F5E4B]">
                      ({formatScaledAmount(multiplier)}×)
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Source, Source URL & Recipe Version */}
            <div className="pt-3 border-t border-[#F2F4F2] flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[#646D68]">
                {(recipe.source || safeSourceUrl) && (
                  <span>
                    Forrás:{' '}
                    <strong className="font-medium text-[#141715]">
                      {recipe.source || 'Webes recept'}
                    </strong>
                  </span>
                )}
                {(recipe.source || safeSourceUrl) && <span aria-hidden="true">·</span>}
                <span className="font-mono tabular-nums text-[#5C645F]">
                  Verzió: v{recipe.version}
                </span>
              </div>
              {safeSourceUrl && (
                <a
                  href={safeSourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[#1F5E4B] font-medium hover:underline"
                >
                  Eredeti oldal
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Main Content Grid: Ingredients (with Scaler) + Instructions */}
      <div className="grid grid-cols-1 lg:grid-cols-[360px_1fr] gap-8 items-start">
        {/* Ingredients Column */}
        <section className="bg-white border border-[#E5E8E6] rounded-2xl p-6">
          <div className="flex items-center justify-between gap-2 pb-4 border-b border-[#ECEFED]">
            <h2 className="font-display text-xl font-semibold text-[#141715]">Hozzávalók</h2>
            {Math.abs(multiplier - 1) > 0.001 && (
              <button
                type="button"
                onClick={() => applyMultiplier(1)}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#1F5E4B] hover:underline whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3 h-3" />
                Alap (1×)
              </button>
            )}
          </div>

          {/* Ingredient Scaler Controls */}
          <div className="py-4 border-b border-[#ECEFED] space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#5C645F]">Mennyiség méretezése</span>
              <span className="text-xs font-mono tabular-nums font-semibold text-[#1F5E4B]">
                {formatScaledAmount(multiplier)}×
              </span>
            </div>

            <div className="grid grid-cols-6 gap-1 p-1 bg-[#F2F4F3] rounded-lg">
              {PRESET_SCALES.map((preset) => {
                const active = Math.abs(multiplier - preset) < 0.01;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => applyMultiplier(preset)}
                    className={`py-1.5 text-xs font-mono tabular-nums font-medium rounded-md transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-white text-[#141715] shadow-xs'
                        : 'text-[#5C645F] hover:text-[#141715]'
                    }`}
                  >
                    {String(preset).replace('.', ',')}×
                  </button>
                );
              })}
            </div>

            {/* Custom multiplier stepper */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => applyMultiplier(multiplier <= 1 ? multiplier - 0.25 : multiplier - 0.5)}
                className="w-8 h-8 flex items-center justify-center rounded-lg border border-[#DCDFE0] text-[#4B5550] hover:bg-[#F7F8F7] transition-colors shrink-0"
                aria-label="Szorzó csökkentése"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <div className="relative flex-1">
                <input
                  type="text"
                  inputMode="decimal"
                  value={customScaleInput}
                  onChange={(e) => handleCustomScaleChange(e.target.value)}
                  aria-label="Egyedi szorzó"
                  className="w-full h-8 px-3 pr-7 text-center text-xs font-mono tabular-nums bg-[#FAFAFA] border border-[#DCDFE0] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1F5E4B]/25 focus:border-[#1F5E4B]"
                />
                <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-[#646D68] pointer-events-none">
                  ×
                </span>
              </div>
              <button
                type="button"
                onClick={() => applyMultiplier(multiplier < 1 ? multiplier + 0.25 : multiplier + 0.5)}
                className="w-8 h-8 flex items-center justify-center rounded-lg border border-[#DCDFE0] text-[#4B5550] hover:bg-[#F7F8F7] transition-colors shrink-0"
                aria-label="Szorzó növelése"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Ingredients List */}
          {recipe.ingredients.length === 0 ? (
            <p className="py-6 text-sm text-[#646D68]">Ehhez a recepthez még nincsenek hozzávalók.</p>
          ) : (
            <ul className="mt-4 space-y-2.5">
              {recipe.ingredients.map((line, idx) => {
                const parsed = scaleIngredientLine(line, multiplier);
                const isHeader = !parsed.scaled && line.trim().endsWith(':');
                const checked = checkedIngredients.has(idx);

                if (isHeader) {
                  return (
                    <li
                      key={idx}
                      className="pt-3 pb-1 text-xs font-semibold text-[#1F5E4B] tracking-wide"
                    >
                      {line}
                    </li>
                  );
                }

                return (
                  <li key={idx}>
                    <button
                      type="button"
                      onClick={() => toggleIngredient(idx)}
                      className="w-full flex items-start gap-3 text-left py-1 rounded-md hover:bg-[#F7F8F7] transition-colors group"
                    >
                      <span
                        className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                          checked
                            ? 'bg-[#1F5E4B] border-[#1F5E4B] text-white'
                            : 'border-[#CBD2CE] group-hover:border-[#1F5E4B]'
                        }`}
                      >
                        {checked && <Check className="w-3 h-3" strokeWidth={2.5} />}
                      </span>
                      <span
                        className={`text-sm leading-snug ${
                          checked ? 'line-through text-[#9CA3AF]' : 'text-[#1F2421]'
                        }`}
                      >
                        {parsed.scaled && (
                          <strong className="font-mono tabular-nums font-semibold text-[#141715] mr-1.5">
                            {parsed.quantity}
                          </strong>
                        )}
                        {parsed.rest}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Right Column: Instructions + Notes + YouTube Video */}
        <div className="space-y-8">
          <section className="bg-white border border-[#E5E8E6] rounded-2xl p-6 sm:p-7">
            <h2 className="font-display text-xl font-semibold text-[#141715] pb-4 border-b border-[#ECEFED]">
              Elkészítés lépésről lépésre
            </h2>

            {recipe.instructions.length === 0 ? (
              <p className="py-6 text-sm text-[#646D68]">Még nem szerepelnek elkészítési lépések.</p>
            ) : (
              <ol className="mt-5 space-y-5">
                {recipe.instructions.map((step, idx) => {
                  const done = completedSteps.has(idx);
                  return (
                    <li key={idx}>
                      <button
                        type="button"
                        onClick={() => toggleStep(idx)}
                        className={`w-full flex items-start gap-4 text-left p-3 -mx-3 rounded-xl transition-colors ${
                          done ? 'bg-[#F7F8F7] opacity-60' : 'hover:bg-[#F9FAF9]'
                        }`}
                      >
                        <span
                          className={`w-7 h-7 rounded-lg font-mono tabular-nums text-xs font-semibold flex items-center justify-center shrink-0 transition-colors ${
                            done
                              ? 'bg-[#1F5E4B] text-white'
                              : 'bg-[#EEF2EF] text-[#1F5E4B]'
                          }`}
                        >
                          {done ? (
                            <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
                          ) : (
                            String(idx + 1).padStart(2, '0')
                          )}
                        </span>
                        <p
                          className={`text-[15px] leading-relaxed pt-0.5 ${
                            done ? 'line-through text-[#646D68]' : 'text-[#1F2421]'
                          }`}
                        >
                          {step}
                        </p>
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>

          {/* Notes */}
          {recipe.notes && (
            <section className="bg-white border border-[#E5E8E6] rounded-2xl p-6">
              <h2 className="font-display text-lg font-semibold text-[#141715] mb-2.5">
                Konyhai megjegyzések
              </h2>
              <p className="text-[15px] leading-relaxed text-[#4B5550] whitespace-pre-line">
                {recipe.notes}
              </p>
            </section>
          )}

          {/* YouTube Video Embed */}
          {youtubeId && (
            <section className="bg-white border border-[#E5E8E6] rounded-2xl p-6">
              <div className="flex items-center justify-between gap-4 mb-4">
                <h2 className="font-display text-lg font-semibold text-[#141715]">
                  Videós útmutató
                </h2>
                <a
                  href={`https://www.youtube.com/watch?v=${youtubeId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#1F5E4B] hover:underline whitespace-nowrap shrink-0"
                >
                  Megnyitás YouTube-on
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-black border border-[#E5E8E6]">
                <iframe
                  src={`https://www.youtube-nocookie.com/embed/${youtubeId}`}
                  title={`${recipe.title} — YouTube videó`}
                  className="absolute inset-0 w-full h-full"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              </div>
            </section>
          )}
        </div>
      </div>
    </div>

      {/* Print Modal (outside .no-print so @media print renders the A4 sheet cleanly) */}
      {showPrintModal && (
        <PrintModal
          recipe={recipe}
          multiplier={multiplier}
          onClose={() => setShowPrintModal(false)}
        />
      )}

      {/* Delete Confirmation Modal */}
      {showDeleteConfirm && (
        <div
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-dialog-title"
        >
          <div className="w-full max-w-md bg-white rounded-2xl border border-[#E5E8E6] shadow-xl p-6">
            <h3
              id="delete-dialog-title"
              className="font-display text-lg font-semibold text-[#141715]"
            >
              Recept törlése
            </h3>
            <p className="mt-2 text-sm text-[#5C645F] leading-relaxed">
              Biztosan törölni szeretnéd a(z){' '}
              <strong className="font-semibold text-[#141715]">{recipe.title}</strong> receptet az
              adatbázisból? Ez a művelet nem vonható vissza.
            </p>
            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setShowDeleteConfirm(false)}
                className="px-4 py-2 text-xs font-medium text-[#4B5550] bg-[#F2F4F3] hover:bg-[#E5E8E6] rounded-lg transition-colors whitespace-nowrap"
              >
                Mégse
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-lg transition-colors disabled:opacity-60 whitespace-nowrap"
              >
                {deleting ? 'Törlés...' : 'Végleges törlés'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
