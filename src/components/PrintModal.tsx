import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, FileText, Image as ImageIcon, Loader2, Printer, X } from 'lucide-react';
import { getRecipePdfUrl, getRecipePrintPageUrl } from '../services/api';
import type { PrintMode, Recipe } from '../types/recipe';
import {
  formatScaledAmount,
  formatScaledServings,
  scaleIngredientLine,
} from '../utils/scaling';
import { RecipeImage } from './RecipeImage';

interface PrintModalProps {
  recipe: Recipe;
  multiplier: number;
  onClose: () => void;
}

export function PrintModal({ recipe, multiplier, onClose }: PrintModalProps) {
  const [mode, setMode] = useState<PrintMode>('photo');
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [notice, setNotice] = useState<{ type: 'info' | 'error'; text: string } | null>(null);

  const scaledServings = formatScaledServings(recipe.servings, multiplier);
  const scaleBadge =
    Math.abs(multiplier - 1) > 0.001 ? `${formatScaledAmount(multiplier)}× adagolás` : '';

  const metadataParts = [
    recipe.prepTime ? `Idő: ${recipe.prepTime}` : '',
    scaledServings ? `Adag: ${scaledServings}` : '',
    scaleBadge,
    recipe.source ? `Forrás: ${recipe.source}` : '',
    recipe.rating > 0 ? `Értékelés: ${recipe.rating}/5` : '',
    `Verzió: v${recipe.version}`,
  ].filter(Boolean);

  useEffect(() => {
    document.body.classList.add('has-print-portal');
    document.body.classList.toggle('print-photo', mode === 'photo');
    document.body.classList.toggle('print-compact', mode === 'compact');

    return () => {
      document.body.classList.remove('has-print-portal', 'print-photo', 'print-compact');
    };
  }, [mode]);

  const handleDownloadPdf = async () => {
    setDownloadingPdf(true);
    setNotice(null);
    try {
      const pdfUrl = getRecipePdfUrl(recipe.id, mode, multiplier);
      const res = await fetch(pdfUrl);
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData?.error || 'Nem sikerült elkészíteni a nyomtatható PDF-et.');
      }
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const safeSlug = recipe.title
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 60);

      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = `${safeSlug || 'recept'}-${mode === 'photo' ? 'fenykepes' : 'helytakarekos'}-v${recipe.version}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
      setNotice({
        type: 'info',
        text: 'A nyomtatható A4-es PDF elkészült és letöltődött. Megnyitás után bármelyik nyomtatóra azonnal kiküldhető.',
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Hiba történt a PDF generálásakor.',
      });
    } finally {
      setDownloadingPdf(false);
    }
  };

  const isEmbeddedIframe = typeof window !== 'undefined' && window.self !== window.top;
  const printPageUrl = getRecipePrintPageUrl(recipe.id, mode, multiplier);

  const handleBrowserPrint = () => {
    setNotice(null);
    window.print();
  };

  return (
    <>
      {/* Interactive Modal Preview (hidden during browser Ctrl+P) */}
      <div
        className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="print-modal-title"
      >
        <div className="flex flex-col w-full max-w-4xl max-h-[92vh] bg-white rounded-2xl border border-[#E5E8E6] shadow-xl overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4 border-b border-[#E5E8E6] bg-[#FAFAFA]">
            <div>
              <h2
                id="print-modal-title"
                className="font-display text-lg font-semibold text-[#141715]"
              >
                Recept nyomtatása
              </h2>
              <p className="text-xs text-[#646D68] mt-0.5">
                Válaszd ki a nyomtatási sablont — a jelenlegi ({formatScaledAmount(multiplier)}×)
                mennyiségekkel készül.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="inline-flex items-center p-1 bg-[#ECEFED] rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setMode('photo');
                    setNotice(null);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    mode === 'photo'
                      ? 'bg-white text-[#141715] shadow-xs'
                      : 'text-[#5C645F] hover:text-[#141715]'
                  }`}
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  1. Fényképpel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('compact');
                    setNotice(null);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    mode === 'compact'
                      ? 'bg-white text-[#141715] shadow-xs'
                      : 'text-[#5C645F] hover:text-[#141715]'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  2. Fénykép nélkül (helytakarékos)
                </button>
              </div>

              {isEmbeddedIframe ? (
                <a
                  href={printPageUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1F5E4B] hover:bg-[#174839] rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Printer className="w-4 h-4" />
                  Nyomtatás
                </a>
              ) : (
                <button
                  type="button"
                  onClick={handleBrowserPrint}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1F5E4B] hover:bg-[#174839] rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Printer className="w-4 h-4" />
                  Nyomtatás
                </button>
              )}

              <button
                type="button"
                disabled={downloadingPdf}
                onClick={handleDownloadPdf}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#141715] bg-white border border-[#DCDFE0] hover:bg-[#F2F4F3] rounded-lg transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                {downloadingPdf ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    PDF...
                  </>
                ) : (
                  <>
                    <Download className="w-3.5 h-3.5" />
                    PDF letöltése
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={onClose}
                className="p-2 text-[#646D68] hover:text-[#141715] rounded-lg hover:bg-[#ECEFED] transition-colors"
                aria-label="Bezárás"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {notice && (
            <div
              className={`px-6 py-2.5 border-b text-xs font-medium ${
                notice.type === 'error'
                  ? 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
                  : 'bg-[#ECF5F1] border-[#D1E5DC] text-[#14533E]'
              }`}
            >
              {notice.text}
            </div>
          )}

          <div className="flex-1 overflow-y-auto bg-[#ECEFED] p-6">
            <div className="mx-auto bg-white border border-[#DCDFE0] shadow-sm rounded-md max-w-[740px] p-8 sm:p-10">
              <PrintableSheet
                recipe={recipe}
                mode={mode}
                multiplier={multiplier}
                metadataParts={metadataParts}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Body-level Portal Sheet for direct browser Ctrl+P printing */}
      {createPortal(
        <div className="hidden print-portal-sheet">
          <PrintableSheet
            recipe={recipe}
            mode={mode}
            multiplier={multiplier}
            metadataParts={metadataParts}
          />
        </div>,
        document.body
      )}
    </>
  );
}

interface PrintableSheetProps {
  recipe: Recipe;
  mode: PrintMode;
  multiplier: number;
  metadataParts: string[];
}

function PrintableSheet({
  recipe,
  mode,
  multiplier,
  metadataParts,
}: PrintableSheetProps) {
  const isCompact = mode === 'compact';

  return (
    <div className={`print-sheet text-[#141715] ${isCompact ? 'space-y-4' : 'space-y-6'}`}>
      {/* Header */}
      <div className={isCompact ? 'border-b border-[#141715] pb-2.5' : 'border-b border-[#E5E8E6] pb-4'}>
        <h1
          className={`print-title font-display font-bold text-[#141715] ${
            isCompact ? 'text-xl leading-tight' : 'text-3xl leading-tight'
          }`}
        >
          {recipe.title}
        </h1>

        {metadataParts.length > 0 && (
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#4B5550] tabular-nums">
            {metadataParts.map((part, idx) => (
              <span key={`${part}-${idx}`} className="inline-flex items-center gap-2.5">
                {idx > 0 && <span aria-hidden="true">·</span>}
                <span>{part}</span>
              </span>
            ))}
          </div>
        )}

        {!isCompact && recipe.description && (
          <p className="mt-2.5 text-sm leading-relaxed text-[#4B5550]">{recipe.description}</p>
        )}
      </div>

      {/* Photo block (only in photo mode) */}
      {!isCompact && recipe.imageUrl && (
        <div className="print-photo-block print-avoid-break overflow-hidden rounded-lg border border-[#E5E8E6]">
          <RecipeImage
            src={recipe.imageUrl}
            alt={recipe.title}
            className="print-photo-img w-full h-56 object-cover"
          />
        </div>
      )}

      {/* Main Content: compact 2-column vs spacious photo layout */}
      <div
        className={
          isCompact
            ? 'print-columns grid grid-cols-1 sm:grid-cols-[1fr_1.65fr] gap-6'
            : 'grid grid-cols-1 md:grid-cols-[1fr_1.5fr] gap-8'
        }
      >
        {/* Ingredients */}
        <section>
          <h2
            className={`font-sans font-semibold text-[#141715] ${
              isCompact
                ? 'text-xs uppercase tracking-wider border-b border-[#D1D5D3] pb-1 mb-2'
                : 'text-base border-b border-[#E5E8E6] pb-2 mb-3'
            }`}
          >
            Hozzávalók
          </h2>
          <ul className={isCompact ? 'space-y-1 text-xs' : 'space-y-1.5 text-sm'}>
            {recipe.ingredients.map((line, idx) => {
              const parsed = scaleIngredientLine(line, multiplier);
              const isSectionHeader = !parsed.scaled && line.trim().endsWith(':');
              if (isSectionHeader) {
                return (
                  <li key={idx} className="pt-2 pb-0.5 font-semibold text-[#141715]">
                    {line}
                  </li>
                );
              }
              return (
                <li key={idx} className="flex items-baseline gap-1.5 leading-snug">
                  <span className="text-[#8A948E]" aria-hidden="true">
                    •
                  </span>
                  <span>
                    {parsed.scaled && (
                      <strong className="font-mono tabular-nums font-semibold mr-1">
                        {parsed.quantity}
                      </strong>
                    )}
                    {parsed.rest}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>

        {/* Instructions */}
        <section>
          <h2
            className={`font-sans font-semibold text-[#141715] ${
              isCompact
                ? 'text-xs uppercase tracking-wider border-b border-[#D1D5D3] pb-1 mb-2'
                : 'text-base border-b border-[#E5E8E6] pb-2 mb-3'
            }`}
          >
            Elkészítés
          </h2>
          <ol className={isCompact ? 'space-y-2 text-xs leading-relaxed' : 'space-y-3 text-sm leading-relaxed'}>
            {recipe.instructions.map((step, idx) => (
              <li key={idx} className="flex gap-2.5 print-avoid-break">
                <span className="font-mono tabular-nums font-semibold text-[#4B5550] shrink-0">
                  {idx + 1}.
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        </section>
      </div>

      {/* Notes */}
      {recipe.notes && (
        <section
          className={`print-avoid-break border-t border-[#E5E8E6] ${
            isCompact ? 'pt-2.5 text-xs' : 'pt-4 text-sm'
          }`}
        >
          <span className="font-semibold text-[#141715] mr-1.5">Megjegyzés:</span>
          <span className="text-[#4B5550] whitespace-pre-line">{recipe.notes}</span>
        </section>
      )}

      {/* Footer source line */}
      {(recipe.sourceUrl || recipe.tags.length > 0) && (
        <div className="pt-2 border-t border-[#ECEFED] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#646D68]">
          <span>{recipe.tags.join(' · ')}</span>
          {recipe.sourceUrl && <span className="truncate max-w-[360px]">{recipe.sourceUrl}</span>}
        </div>
      )}
    </div>
  );
}
