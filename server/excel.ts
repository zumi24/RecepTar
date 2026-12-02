import ExcelJS from 'exceljs';
import type { Recipe, RecipeInput, TagStat } from '../src/types/recipe.ts';
import { readLocalImageForExport, saveImageBufferToUploads } from './media.ts';
import { sanitizeImageUrlField, sanitizeUrlField } from './security.ts';

const BASE_RECIPE_COLUMNS = [
  { header: 'Cím', key: 'title', width: 32 },
  { header: 'Leírás', key: 'description', width: 42 },
  { header: 'Adag', key: 'servings', width: 16 },
  { header: 'Elkészítési idő', key: 'prepTime', width: 18 },
  { header: 'Forrás / Szerző', key: 'source', width: 24 },
  { header: 'Forrás URL', key: 'sourceUrl', width: 30 },
  { header: 'Értékelés (0-5)', key: 'rating', width: 16 },
  { header: 'Címkék (vesszővel)', key: 'tags', width: 28 },
  { header: 'Hozzávalók (soronként)', key: 'ingredients', width: 44 },
  { header: 'Utasítások (soronként)', key: 'instructions', width: 54 },
  { header: 'Megjegyzések', key: 'notes', width: 36 },
  { header: 'YouTube URL', key: 'youtubeUrl', width: 30 },
  { header: 'Fénykép URL', key: 'imageUrl', width: 32 },
  { header: 'Verzió', key: 'version', width: 10 },
  { header: 'Létrehozva', key: 'createdAt', width: 20 },
  { header: 'Módosítva', key: 'updatedAt', width: 20 },
] as const;

function safeCellText(val: string): string {
  const str = String(val ?? '');
  if (/^[=@+]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

function styleHeaderRow(row: ExcelJS.Row): void {
  row.height = 24;
  row.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
  row.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF1F5E4B' },
  };
  row.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
}

export async function generateDatabaseExcelBuffer(
  recipes: Recipe[],
  tags: TagStat[],
  appVersion: string,
  includeImages = true
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = `ReceptTár ${appVersion}`;
  workbook.created = new Date();

  const recipeSheet = workbook.addWorksheet('Receptek', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  const columns = includeImages
    ? [{ header: 'Fénykép', key: 'photo', width: 18 }, ...BASE_RECIPE_COLUMNS]
    : [...BASE_RECIPE_COLUMNS];

  recipeSheet.columns = columns.map((c) => ({ ...c }));
  styleHeaderRow(recipeSheet.getRow(1));

  for (const r of recipes) {
    const row = recipeSheet.addRow({
      ...(includeImages ? { photo: '' } : {}),
      title: safeCellText(r.title),
      description: safeCellText(r.description),
      servings: safeCellText(r.servings),
      prepTime: safeCellText(r.prepTime),
      source: safeCellText(r.source),
      sourceUrl: safeCellText(r.sourceUrl),
      rating: r.rating,
      tags: safeCellText(r.tags.join(', ')),
      ingredients: safeCellText(r.ingredients.join('\n')),
      instructions: safeCellText(r.instructions.join('\n')),
      notes: safeCellText(r.notes),
      youtubeUrl: safeCellText(r.youtubeUrl),
      imageUrl: safeCellText(r.imageUrl),
      version: r.version ?? 1,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    });
    row.alignment = { vertical: 'top', wrapText: true };

    if (includeImages && r.imageUrl) {
      const img = readLocalImageForExport(r.imageUrl);
      if (img && img.format.excelExt) {
        const imageId = workbook.addImage({
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          buffer: img.buffer as any,
          extension: img.format.excelExt,
        });
        row.height = 66;
        recipeSheet.addImage(imageId, {
          tl: { col: 0, row: row.number - 1 },
          ext: { width: 112, height: 84 },
        });
      }
    }
  }

  const tagSheet = workbook.addWorksheet('Címkék', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  tagSheet.columns = [
    { header: 'Címke neve', key: 'name', width: 28 },
    { header: 'Receptek száma', key: 'count', width: 18 },
  ];
  styleHeaderRow(tagSheet.getRow(1));

  for (const t of tags) {
    tagSheet.addRow({
      name: safeCellText(t.name),
      count: t.count,
    });
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export async function generateExcelTemplateBuffer(appVersion: string): Promise<Buffer> {
  const sample: Recipe = {
    id: 0,
    version: 1,
    title: 'Példa: Házi Palacsinta',
    description: 'Vékony, rugalmas alap palacsintatészta édes vagy sós töltelékhez.',
    servings: '12 db',
    prepTime: '30 perc',
    source: 'Családi füzet',
    sourceUrl: '',
    rating: 5,
    ingredients: [
      '200 g finomliszt',
      '2 db tojás',
      '3 dl tej',
      '1,5 dl szénsavas ásványvíz',
      '2 ek étolaj',
      '1 csipet só',
    ],
    instructions: [
      'Keverd csomómentesre a tojást, lisztet, sót és a tejet.',
      'Add hozzá az ásványvizet és az olajat, majd pihentesd 15 percet.',
      'Forró palacsintasütőben süsd mindkét oldalát aranybarnára.',
    ],
    notes: 'Az első palacsinta előtt kevés olajjal kend ki a serpenyőt.',
    tags: ['Desszert', 'Gyors'],
    youtubeUrl: '',
    imageUrl: '',
    createdAt: '',
    updatedAt: '',
  };

  return generateDatabaseExcelBuffer(
    [sample],
    [
      { id: 1, name: 'Desszert', count: 1 },
      { id: 2, name: 'Gyors', count: 1 },
    ],
    appVersion,
    true
  );
}

function cellToString(val: ExcelJS.CellValue): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val.replace(/^'(?=[=@+])/, '').trim();
  if (typeof val === 'number' || typeof val === 'boolean') return String(val).trim();
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'object') {
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText
        .map((r) => r.text || '')
        .join('')
        .replace(/^'(?=[=@+])/, '')
        .trim();
    }
    if ('text' in val && typeof val.text === 'string') {
      return val.text.trim();
    }
    if ('hyperlink' in val && typeof val.hyperlink === 'string') {
      return val.hyperlink.trim();
    }
    if ('result' in val && val.result !== undefined && val.result !== null) {
      return String(val.result).trim();
    }
  }
  return '';
}

function normalizeHeaderKey(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '');
}

function mapHeaderToField(header: string): keyof RecipeInput | null {
  const key = normalizeHeaderKey(header);
  if (!key) return null;
  if (key === 'cim' || key === 'title' || key === 'nev' || key === 'receptnev') return 'title';
  if (key === 'leiras' || key === 'description' || key === 'rovidleiras') return 'description';
  if (key === 'adag' || key === 'servings' || key === 'adagszam') return 'servings';
  if (key === 'elkeszitesiido' || key === 'ido' || key === 'preptime' || key === 'time')
    return 'prepTime';
  if (key === 'forrasszerzo' || key === 'forras' || key === 'szerzo' || key === 'source')
    return 'source';
  if (key === 'forrasurl' || key === 'sourceurl' || key === 'receptforrasurl') return 'sourceUrl';
  if (key.startsWith('ertekeles') || key === 'rating' || key === 'csillag') return 'rating';
  if (key.startsWith('cimke') || key === 'tags' || key === 'tag') return 'tags';
  if (key.startsWith('hozzavalok') || key === 'ingredients') return 'ingredients';
  if (key.startsWith('utasitasok') || key === 'elkeszites' || key === 'instructions')
    return 'instructions';
  if (key.startsWith('megjegyzes') || key === 'notes') return 'notes';
  if (key.includes('youtube')) return 'youtubeUrl';
  if (key === 'fenykepurl' || key === 'kepurl' || key === 'imageurl') return 'imageUrl';
  if (key === 'verzio' || key === 'version') return 'version';
  return null;
}

function extractEmbeddedImagesByRow(
  workbook: ExcelJS.Workbook,
  sheet: ExcelJS.Worksheet
): Map<number, Buffer> {
  const rowImageMap = new Map<number, Buffer>();
  const images = sheet.getImages();
  if (!images || images.length === 0) return rowImageMap;

  for (const img of images) {
    const tl = img.range?.tl as { nativeRow?: number; row?: number } | undefined;
    const rawRow =
      typeof tl?.nativeRow === 'number'
        ? tl.nativeRow
        : typeof tl?.row === 'number'
        ? Math.floor(tl.row)
        : -1;
    if (rawRow < 1) continue; // skip header row (0) or invalid

    const rowNumber = rawRow + 1; // 1-based Excel row number
    if (rowImageMap.has(rowNumber)) continue;

    const media = workbook.getImage(Number(img.imageId)) as
      | { buffer?: Buffer | Uint8Array | ArrayBuffer }
      | undefined;
    if (!media?.buffer) continue;

    const buf = Buffer.isBuffer(media.buffer)
      ? media.buffer
      : media.buffer instanceof Uint8Array
      ? Buffer.from(media.buffer)
      : Buffer.from(new Uint8Array(media.buffer));

    if (buf.length > 0) {
      rowImageMap.set(rowNumber, buf);
    }
  }

  return rowImageMap;
}

export async function parseRecipesFromExcelBuffer(buffer: Buffer): Promise<{
  recipes: Partial<RecipeInput>[];
  tags: string[];
  importedImages: number;
}> {
  const workbook = new ExcelJS.Workbook();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await workbook.xlsx.load(buffer as any);

  const recipeSheet =
    workbook.getWorksheet('Receptek') ||
    workbook.getWorksheet('Recipes') ||
    workbook.worksheets[0];

  if (!recipeSheet || recipeSheet.rowCount < 2) {
    throw new Error('Az Excel fájl üres vagy nem tartalmaz recept sorokat.');
  }

  const headerRow = recipeSheet.getRow(1);
  const colFieldMap = new Map<number, keyof RecipeInput>();
  headerRow.eachCell((cell, colNumber) => {
    const field = mapHeaderToField(cellToString(cell.value));
    if (field) {
      colFieldMap.set(colNumber, field);
    }
  });

  if (!Array.from(colFieldMap.values()).includes('title')) {
    throw new Error(
      'Hiányzik a „Cím” (vagy „Title”) oszlop az első sorból. Használd az exportált Excel formátumot vagy az üres sablont.'
    );
  }

  const embeddedImagesByRow = extractEmbeddedImagesByRow(workbook, recipeSheet);
  const recipes: Partial<RecipeInput>[] = [];
  let importedImages = 0;

  for (let rowIdx = 2; rowIdx <= recipeSheet.rowCount; rowIdx++) {
    const row = recipeSheet.getRow(rowIdx);
    const record: Record<string, string> = {};
    let hasAnyValue = false;

    colFieldMap.forEach((field, colNumber) => {
      const text = cellToString(row.getCell(colNumber).value);
      if (text) hasAnyValue = true;
      record[field] = text;
    });

    if (!hasAnyValue || !record.title) continue;

    let imageUrl = sanitizeImageUrlField(record.imageUrl || '');
    const embeddedBuf = embeddedImagesByRow.get(rowIdx);
    if (embeddedBuf) {
      const savedUrl = saveImageBufferToUploads(embeddedBuf);
      if (savedUrl) {
        imageUrl = savedUrl;
        importedImages++;
      }
    }

    const ratingNum = Number((record.rating || '0').replace(',', '.'));
    const versionNum = Number((record.version || '1').replace(',', '.'));

    const splitLines = (text: string): string[] =>
      text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);

    const splitTags = (text: string): string[] =>
      text
        .split(/[,;|\n]/)
        .map((t) => t.trim())
        .filter(Boolean);

    recipes.push({
      title: record.title,
      description: record.description || '',
      servings: record.servings || '',
      prepTime: record.prepTime || '',
      source: record.source || '',
      sourceUrl: sanitizeUrlField(record.sourceUrl || ''),
      rating: Number.isFinite(ratingNum) ? Math.max(0, Math.min(5, Math.round(ratingNum))) : 0,
      tags: splitTags(record.tags || ''),
      ingredients: splitLines(record.ingredients || ''),
      instructions: splitLines(record.instructions || '').map((step) =>
        step.replace(/^\d+[.)]\s*/, '').trim()
      ),
      notes: record.notes || '',
      youtubeUrl: sanitizeUrlField(record.youtubeUrl || ''),
      imageUrl,
      version: Number.isFinite(versionNum) && versionNum >= 1 ? Math.round(versionNum) : 1,
    });
  }

  // Optional standalone Tags worksheet
  const tags: string[] = [];
  const tagSheet = workbook.getWorksheet('Címkék') || workbook.getWorksheet('Tags');
  if (tagSheet && tagSheet.rowCount >= 2) {
    for (let rowIdx = 2; rowIdx <= tagSheet.rowCount; rowIdx++) {
      const name = cellToString(tagSheet.getRow(rowIdx).getCell(1).value);
      if (name) tags.push(name);
    }
  }

  return { recipes, tags, importedImages };
}
