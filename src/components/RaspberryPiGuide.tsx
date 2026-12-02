import { useRef, useState } from 'react';
import { Check, Copy, Database, Download, FileSpreadsheet, Server, Upload } from 'lucide-react';
import { importBackupJson } from '../services/api';

interface RaspberryPiGuideProps {
  recipeCount: number;
  onBackupImported: () => Promise<void>;
  onOpenBackup?: () => void;
}

const VENV_COMMANDS = `# 1. Frontend lefordítása (elég egyszer lefuttatni)
npm install
npm run build

# 2. Python virtuális környezet (venv) létrehozása és indítás 5050-es porton
cd raspberry_pi
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt

# Indítás a helyi hálózaton (0.0.0.0:5050)
PORT=5050 python app.py`;

const SYSTEMD_SERVICE = `[Unit]
Description=ReceptTar Helyi Recept Adatbazis (5050)
After=network.target

[Service]
User=pi
WorkingDirectory=/home/pi/recepttar/raspberry_pi
Environment="PORT=5050"
ExecStart=/home/pi/recepttar/raspberry_pi/venv/bin/python app.py
Restart=always

[Install]
WantedBy=multi-user.target`;

export function RaspberryPiGuide({
  recipeCount,
  onBackupImported,
  onOpenBackup,
}: RaspberryPiGuideProps) {
  const [copiedBlock, setCopiedBlock] = useState<'venv' | 'systemd' | null>(null);
  const [importing, setImporting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const copyCode = async (text: string, id: 'venv' | 'systemd') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedBlock(id);
      setTimeout(() => setCopiedBlock(null), 2000);
    } catch {
      // Clipboard might be restricted in some iframe contexts
    }
  };

  const handleImportFile = async (file: File | null) => {
    if (!file) return;
    setImporting(true);
    setStatusMessage(null);
    try {
      const content = await file.text();
      const parsed = JSON.parse(content);
      const res = await importBackupJson(parsed, 'merge');
      await onBackupImported();
      const imgNote =
        res.importedImages > 0 ? ` (${res.importedImages} fényképpel együtt)` : '';
      setStatusMessage({
        type: 'success',
        text: `${res.importedRecipes} recept sikeresen importálva${imgNote} a helyi SQLite adatbázisba.`,
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Hibás vagy nem olvasható JSON mentési fájl.',
      });
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-8 pb-16">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#141715]">
          Raspberry Pi 4 telepítés (venv, 5050-es port)
        </h1>
        <p className="mt-1.5 text-sm text-[#5C645F] leading-relaxed">
          A projekt tartalmaz egy kész, könnyűsúlyú Python Flask + Waitress + SQLite szervert (
          <code className="font-mono text-xs bg-[#EEF2EF] px-1.5 py-0.5 rounded">
            raspberry_pi/app.py
          </code>
          ), amely virtuális környezetben (<code className="font-mono text-xs">venv</code>) futva a
          helyi hálózat minden eszközéről (telefon, tablet, laptop) elérhető a{' '}
          <code className="font-mono text-xs bg-[#EEF2EF] px-1.5 py-0.5 rounded">
            http://&lt;raspberry-ip&gt;:5050
          </code>{' '}
          címen.
        </p>
      </div>

      {/* Backup & Restore Card */}
      <section className="p-6 bg-white border border-[#E5E8E6] rounded-2xl space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#141715]">
              Adatbázis mentés és költöztetés (Excel / JSON)
            </h2>
            <p className="mt-1 text-xs text-[#5C645F]">
              Jelenleg <strong className="font-mono tabular-nums text-[#141715]">{recipeCount}</strong>{' '}
              recept található a helyi SQLite adatbázisban. Exportálhatod őket Excelbe vagy JSON-be,
              illetve importálhatsz egy korábbi mentést a Raspberry Pi-re.
            </p>
          </div>
          <Server className="w-5 h-5 text-[#1F5E4B] shrink-0" />
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <a
            href="/api/export/excel?includeImages=1"
            download
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1F5E4B] hover:bg-[#174839] rounded-lg transition-colors whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Export Excelbe képekkel (.xlsx)
          </a>

          <a
            href="/api/export/json?includeImages=1"
            download
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-[#141715] bg-[#F2F4F3] hover:bg-[#E5E8E6] rounded-lg transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export JSON-be képekkel (.json)
          </a>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={(e) => handleImportFile(e.target.files?.[0] ?? null)}
            className="hidden"
          />
          <button
            type="button"
            disabled={importing}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-[#141715] bg-[#F2F4F3] hover:bg-[#E5E8E6] rounded-lg transition-colors whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            {importing ? 'Importálás...' : 'Gyors JSON import'}
          </button>

          {onOpenBackup && (
            <button
              type="button"
              onClick={onOpenBackup}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1F5E4B] hover:underline whitespace-nowrap"
            >
              <Database className="w-3.5 h-3.5" />
              Teljes Import / Export nézet →
            </button>
          )}
        </div>

        {statusMessage && (
          <p
            className={`text-xs font-medium px-3 py-2 rounded-lg ${
              statusMessage.type === 'success'
                ? 'bg-[#E6F4EE] text-[#14533E]'
                : 'bg-[#FEF2F2] text-[#B91C1C]'
            }`}
          >
            {statusMessage.text}
          </p>
        )}
      </section>

      {/* Venv Startup Block */}
      <section className="bg-white border border-[#E5E8E6] rounded-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#ECEFED] bg-[#FAFAFA]">
          <span className="text-xs font-semibold text-[#141715]">
            1. Indítás Python venv környezetben (port: 5050)
          </span>
          <button
            type="button"
            onClick={() => copyCode(VENV_COMMANDS, 'venv')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1F5E4B] hover:underline whitespace-nowrap"
          >
            {copiedBlock === 'venv' ? (
              <>
                <Check className="w-3.5 h-3.5" />
                Másolva
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                Parancsok másolása
              </>
            )}
          </button>
        </div>
        <pre className="p-5 text-xs font-mono leading-relaxed text-[#1F2421] bg-[#F8FAF9] overflow-x-auto">
          {VENV_COMMANDS}
        </pre>
      </section>

      {/* Systemd Autostart Block */}
      <section className="bg-white border border-[#E5E8E6] rounded-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#ECEFED] bg-[#FAFAFA]">
          <span className="text-xs font-semibold text-[#141715]">
            2. Automatikus háttérben futtatás (/etc/systemd/system/recepttar.service)
          </span>
          <button
            type="button"
            onClick={() => copyCode(SYSTEMD_SERVICE, 'systemd')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1F5E4B] hover:underline whitespace-nowrap"
          >
            {copiedBlock === 'systemd' ? (
              <>
                <Check className="w-3.5 h-3.5" />
                Másolva
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                Konfiguráció másolása
              </>
            )}
          </button>
        </div>
        <pre className="p-5 text-xs font-mono leading-relaxed text-[#1F2421] bg-[#F8FAF9] overflow-x-auto">
          {SYSTEMD_SERVICE}
        </pre>
      </section>
    </div>
  );
}
