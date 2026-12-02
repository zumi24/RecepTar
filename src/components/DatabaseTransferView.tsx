import { useRef, useState } from 'react';
import {
  AlertTriangle,
  Database,
  Download,
  FileJson,
  FileSpreadsheet,
  Image as ImageIcon,
  Loader2,
  Upload,
} from 'lucide-react';
import { importBackupJson, importExcelDatabase } from '../services/api';
import type { ImportMode, ImportSummary } from '../types/recipe';

interface DatabaseTransferViewProps {
  recipeCount: number;
  tagCount: number;
  onDataChanged: () => Promise<void>;
}

export function DatabaseTransferView({
  recipeCount,
  tagCount,
  onDataChanged,
}: DatabaseTransferViewProps) {
  const [includeImages, setIncludeImages] = useState(true);
  const [importMode, setImportMode] = useState<ImportMode>('merge');
  const [pendingFile, setPendingFile] = useState<{
    file: File;
    format: 'excel' | 'json';
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const jsonInputRef = useRef<HTMLInputElement>(null);
  const excelInputRef = useRef<HTMLInputElement>(null);

  const executeImport = async (file: File, format: 'excel' | 'json', mode: ImportMode) => {
    setBusy(true);
    setFeedback(null);
    setPendingFile(null);
    try {
      let summary: ImportSummary;
      if (format === 'excel') {
        summary = await importExcelDatabase(file, mode);
      } else {
        const text = await file.text();
        const parsed = JSON.parse(text);
        summary = await importBackupJson(parsed, mode);
      }
      await onDataChanged();
      const imagePart =
        summary.importedImages > 0
          ? `, ${summary.importedImages} beágyazott fénykép visszaállítva`
          : '';
      setFeedback({
        type: 'success',
        text:
          mode === 'replace'
            ? `Adatbázis sikeresen lecserélve: ${summary.importedRecipes} recept és ${summary.totalTags} címke aktív${imagePart}.`
            : `Sikeres hozzáfűzés: ${summary.importedRecipes} új recept importálva${imagePart} (összesen ${summary.totalRecipes} recept és ${summary.totalTags} címke az adatbázisban).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Nem sikerült beolvasni a kiválasztott adatbázis fájlt.',
      });
    } finally {
      setBusy(false);
      if (jsonInputRef.current) jsonInputRef.current.value = '';
      if (excelInputRef.current) excelInputRef.current.value = '';
    }
  };

  const handleFilePicked = (file: File | null, format: 'excel' | 'json') => {
    if (!file) return;
    if (importMode === 'replace') {
      setPendingFile({ file, format });
    } else {
      executeImport(file, format, 'merge');
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-8 pb-16">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#141715]">
            Adatbázis import és export
          </h1>
          <p className="mt-1.5 text-sm text-[#5C645F] max-w-2xl leading-relaxed">
            Mentsd le a teljes recepttárat és címkelistát Excel (`.xlsx`) vagy JSON (`.json`)
            formátumban, illetve töltsd vissza vagy fűzd hozzá újabb receptekkel egyetlen lépésben.
          </p>
        </div>

        <div className="flex items-center gap-4 text-xs text-[#5C645F] font-mono tabular-nums">
          <span>{recipeCount} recept</span>
          <span aria-hidden="true">·</span>
          <span>{tagCount} címke</span>
        </div>
      </div>

      {/* EXPORT SECTION */}
      <section className="bg-white border border-[#E5E8E6] rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Download className="w-4 h-4 text-[#1F5E4B]" />
            <h2 className="font-display text-lg font-semibold text-[#141715]">
              Teljes adatbázis exportálása
            </h2>
          </div>

          <label className="inline-flex items-center gap-2.5 text-xs font-medium text-[#141715] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeImages}
              onChange={(e) => setIncludeImages(e.target.checked)}
              className="w-4 h-4 rounded border-[#C7D1CB] accent-[#1F5E4B] cursor-pointer"
            />
            <span className="inline-flex items-center gap-1.5">
              <ImageIcon className="w-3.5 h-3.5 text-[#1F5E4B]" />
              Fényképek beágyazása az exportba
            </span>
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Excel Export */}
          <div className="flex flex-col justify-between p-5 rounded-xl border border-[#E5E8E6] bg-[#FAFBF9]">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-[#141715]">
                <FileSpreadsheet className="w-4 h-4 text-[#1F5E4B]" />
                Excel munkafüzet (.xlsx)
              </div>
              <p className="mt-1.5 text-xs text-[#5C645F] leading-relaxed">
                {includeImages
                  ? 'Két munkalapot tartalmaz (Receptek és Címkék), a receptek fényképei pedig közvetlenül a cellákba ágyazva jelennek meg és importáláskor automatikusan visszaállnak.'
                  : 'Könnyű, szöveges munkafüzet (Receptek és Címkék munkalapokkal) képek beágyazása nélkül.'}
              </p>
            </div>
            <div className="mt-5 flex flex-wrap items-center gap-2.5">
              <a
                href={`/api/export/excel?includeImages=${includeImages ? '1' : '0'}`}
                download
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1F5E4B] hover:bg-[#174839] rounded-lg transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                {includeImages ? 'Export Excelbe képekkel (.xlsx)' : 'Export Excelbe (.xlsx)'}
              </a>
              <a
                href="/api/export/excel-template"
                download
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#37413C] bg-white border border-[#DCDFE0] hover:bg-[#F2F4F3] rounded-lg transition-colors whitespace-nowrap"
              >
                Üres sablon (.xlsx)
              </a>
            </div>
          </div>

          {/* JSON Export */}
          <div className="flex flex-col justify-between p-5 rounded-xl border border-[#E5E8E6] bg-[#FAFBF9]">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-[#141715]">
                <FileJson className="w-4 h-4 text-[#1F5E4B]" />
                Teljes JSON mentés (.json)
              </div>
              <p className="mt-1.5 text-xs text-[#5C645F] leading-relaxed">
                {includeImages
                  ? 'Minden recept mezőt, verziószámot, címkét és a feltöltött fényképeket is beágyazva menti egyetlen hordozható fájlba — ideális Raspberry Pi költöztetéshez.'
                  : 'Minden recept mezőt, verziószámot és címkét menti fényképek beágyazása nélkül, kisebb fájlmérettel.'}
              </p>
            </div>
            <div className="mt-5">
              <a
                href={`/api/export/json?includeImages=${includeImages ? '1' : '0'}`}
                download
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1F5E4B] hover:bg-[#174839] rounded-lg transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                {includeImages ? 'Export JSON-be képekkel (.json)' : 'Export JSON-be (.json)'}
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* IMPORT SECTION */}
      <section className="bg-white border border-[#E5E8E6] rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Upload className="w-4 h-4 text-[#1F5E4B]" />
            <h2 className="font-display text-lg font-semibold text-[#141715]">
              Adatbázis importálása
            </h2>
          </div>

          {/* Import Mode Segmented Control */}
          <div
            className="inline-flex items-center p-1 bg-[#ECEFED] rounded-lg"
            role="group"
            aria-label="Importálási mód"
          >
            <button
              type="button"
              onClick={() => setImportMode('merge')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                importMode === 'merge'
                  ? 'bg-white text-[#141715] shadow-xs'
                  : 'text-[#5C645F] hover:text-[#141715]'
              }`}
            >
              Hozzáfűzés a meglévőkhöz
            </button>
            <button
              type="button"
              onClick={() => setImportMode('replace')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                importMode === 'replace'
                  ? 'bg-white text-[#B91C1C] shadow-xs'
                  : 'text-[#5C645F] hover:text-[#141715]'
              }`}
            >
              Teljes adatbázis csere
            </button>
          </div>
        </div>

        <p className="text-xs text-[#5C645F] leading-relaxed">
          {importMode === 'merge'
            ? 'Hozzáfűzés módban a jelenlegi receptek és címkék megmaradnak, a feltöltött fájl tartalma pedig hozzáadódik az adatbázishoz.'
            : 'Figyelem: Teljes csere módban a jelenlegi receptek és címkék törlődnek, és pontosan a feltöltött fájl tartalma kerül visszaállításra.'}
        </p>

        <input
          ref={excelInputRef}
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={(e) => handleFilePicked(e.target.files?.[0] ?? null, 'excel')}
          className="hidden"
        />
        <input
          ref={jsonInputRef}
          type="file"
          accept=".json,application/json"
          onChange={(e) => handleFilePicked(e.target.files?.[0] ?? null, 'json')}
          className="hidden"
        />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-5 rounded-xl border border-dashed border-[#C7D1CB] bg-[#FAFBF9] flex flex-col justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#141715]">
                <FileSpreadsheet className="w-4 h-4 text-[#1F5E4B]" />
                Import Excelből (.xlsx)
              </div>
              <p className="text-xs text-[#5C645F]">
                Tölts fel exportált (akár beágyazott fotókkal ellátott) vagy sablon alapján kitöltött Excel munkafüzetet.
              </p>
            </div>
            <div>
              <button
                type="button"
                disabled={busy}
                onClick={() => excelInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#141715] bg-white border border-[#D4DBD7] hover:border-[#1F5E4B] hover:text-[#1F5E4B] rounded-lg transition-colors disabled:opacity-60 whitespace-nowrap"
              >
                {busy ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Importálás...
                  </>
                ) : (
                  <>
                    <Upload className="w-3.5 h-3.5" />
                    Excel (.xlsx) kiválasztása
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="p-5 rounded-xl border border-dashed border-[#C7D1CB] bg-[#FAFBF9] flex flex-col justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#141715]">
                <Database className="w-4 h-4 text-[#1F5E4B]" />
                Import JSON-ből (.json)
              </div>
              <p className="text-xs text-[#5C645F]">
                Teljes recepttár és a beágyazott fényképek automatikus visszaállítása JSON mentésből.
              </p>
            </div>
            <div>
              <button
                type="button"
                disabled={busy}
                onClick={() => jsonInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#141715] bg-white border border-[#D4DBD7] hover:border-[#1F5E4B] hover:text-[#1F5E4B] rounded-lg transition-colors disabled:opacity-60 whitespace-nowrap"
              >
                {busy ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Importálás...
                  </>
                ) : (
                  <>
                    <Upload className="w-3.5 h-3.5" />
                    JSON (.json) kiválasztása
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        {feedback && (
          <div
            className={`p-3.5 rounded-xl text-xs font-medium ${
              feedback.type === 'success'
                ? 'bg-[#E6F4EE] border border-[#C6E5D7] text-[#14533E]'
                : 'bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C]'
            }`}
          >
            {feedback.text}
          </div>
        )}
      </section>

      {/* Replace Confirmation Modal */}
      {pendingFile && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="replace-db-title"
        >
          <div className="w-full max-w-md bg-white rounded-2xl border border-[#E5E8E6] shadow-xl p-6">
            <div className="flex items-center gap-2.5 text-[#B91C1C]">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h3 id="replace-db-title" className="font-display text-lg font-semibold text-[#141715]">
                Teljes adatbázis lecserélése
              </h3>
            </div>
            <p className="mt-2.5 text-sm text-[#4B5550] leading-relaxed">
              A(z) <strong className="font-semibold text-[#141715]">{pendingFile.file.name}</strong>{' '}
              importálása <strong>törli az összes jelenlegi ({recipeCount} db) receptet és címkét</strong>,
              majd a fájl tartalmával helyettesíti őket. Javasolt előtte egy biztonsági mentés
              letöltése.
            </p>
            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setPendingFile(null);
                  if (jsonInputRef.current) jsonInputRef.current.value = '';
                  if (excelInputRef.current) excelInputRef.current.value = '';
                }}
                className="px-4 py-2 text-xs font-medium text-[#4B5550] bg-[#F2F4F3] hover:bg-[#E5E8E6] rounded-lg transition-colors"
              >
                Mégse
              </button>
              <button
                type="button"
                onClick={() => executeImport(pendingFile.file, pendingFile.format, 'replace')}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-lg transition-colors"
              >
                Adatbázis cseréje
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
