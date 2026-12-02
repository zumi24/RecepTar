import 'dotenv/config';
import crypto from 'crypto';
import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  createRecipe,
  createTag,
  deleteRecipe,
  deleteTag,
  getRecipeById,
  importDatabaseBackup,
  listRecipes,
  listTags,
  renameTag,
  updateRecipe,
  updateRecipeRating,
} from './server/db.ts';
import {
  generateDatabaseExcelBuffer,
  generateExcelTemplateBuffer,
  parseRecipesFromExcelBuffer,
} from './server/excel.ts';
import {
  readLocalImageForExport,
  saveDataUrlImageToUploads,
  UPLOADS_DIR,
} from './server/media.ts';
import { generatePrintableRecipeHtml, generateRecipePdfBuffer } from './server/pdf.ts';
import { APP_VERSION } from './src/version.ts';

const PORT = Number(process.env.PORT) || 3000;

const IMAGE_MIME_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

const imageUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
    filename: (_req, file, cb) => {
      const ext = IMAGE_MIME_EXT[file.mimetype];
      if (!ext) {
        return cb(new Error('Csak JPG, PNG, WEBP vagy GIF kép tölthető fel.'), '');
      }
      cb(null, `${crypto.randomUUID()}${ext}`);
    },
  }),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (IMAGE_MIME_EXT[file.mimetype]) {
      cb(null, true);
    } else {
      cb(new Error('Nem támogatott képformátum. Engedélyezett: JPG, PNG, WEBP, GIF.'));
    }
  },
});

const excelUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const okMime =
      file.mimetype === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
      file.mimetype === 'application/octet-stream' ||
      file.mimetype === 'application/zip';
    if (ext === '.xlsx' || okMime) {
      cb(null, true);
    } else {
      cb(new Error('Csak .xlsx formátumú Excel munkafüzet importálható.'));
    }
  },
});

function parseIdParam(raw: string | string[] | undefined): number | null {
  const val = Array.isArray(raw) ? raw[0] : raw;
  if (!val || !/^\d+$/.test(val)) return null;
  const num = Number(val);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

function buildSafeFilenameSlug(title: string): string {
  const slug = title
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
  return slug || 'recept';
}

async function startServer() {
  const app = express();
  const standardJsonParser = express.json({ limit: '5mb' });
  const largeImportJsonParser = express.json({ limit: '50mb' });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.path === '/api/import/json' || req.path === '/api/import/backup') {
      largeImportJsonParser(req, res, next);
      return;
    }
    standardJsonParser(req, res, next);
  });

  // Confined upload image serving
  app.get('/uploads/:filename', (req: Request, res: Response) => {
    const filename = path.basename(String(req.params.filename || ''));
    if (!/^[a-f0-9-]+\.(jpg|png|webp|gif)$/i.test(filename)) {
      res.status(400).json({ error: 'Érvénytelen fájlnév.' });
      return;
    }
    const resolvedPath = path.resolve(UPLOADS_DIR, filename);
    if (!resolvedPath.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(403).json({ error: 'Hozzáférés megtagadva.' });
      return;
    }
    if (!fs.existsSync(resolvedPath)) {
      res.status(404).json({ error: 'A kép nem található.' });
      return;
    }
    res.sendFile(resolvedPath);
  });

  // Health & version info
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, port: PORT, version: APP_VERSION });
  });

  // --- RECIPES CRUD ---
  app.get('/api/recipes', (_req: Request, res: Response) => {
    res.json(listRecipes());
  });

  app.get('/api/recipes/:id', (req: Request, res: Response) => {
    const id = parseIdParam(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Érvénytelen recept azonosító.' });
      return;
    }
    const recipe = getRecipeById(id);
    if (!recipe) {
      res.status(404).json({ error: 'A recept nem található.' });
      return;
    }
    res.json(recipe);
  });

  // Standalone printable page (opens browser's default print dialog cleanly)
  app.get('/api/recipes/:id/print', (req: Request, res: Response) => {
    const id = parseIdParam(req.params.id);
    if (!id) {
      res.status(400).send('Érvénytelen recept azonosító.');
      return;
    }
    const recipe = getRecipeById(id);
    if (!recipe) {
      res.status(404).send('A recept nem található.');
      return;
    }

    const mode = req.query.mode === 'compact' ? 'compact' : 'photo';
    const rawScale = Number(req.query.scale ?? 1);
    const scale =
      Number.isFinite(rawScale) && rawScale >= 0.1 && rawScale <= 50 ? rawScale : 1;

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(generatePrintableRecipeHtml(recipe, mode, scale));
  });

  // Native printable A4 PDF generation (mode=photo|compact, scale=number)
  app.get('/api/recipes/:id/pdf', async (req: Request, res: Response) => {
    const id = parseIdParam(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Érvénytelen recept azonosító.' });
      return;
    }
    const recipe = getRecipeById(id);
    if (!recipe) {
      res.status(404).json({ error: 'A recept nem található.' });
      return;
    }

    const mode = req.query.mode === 'compact' ? 'compact' : 'photo';
    const rawScale = Number(req.query.scale ?? 1);
    const scale =
      Number.isFinite(rawScale) && rawScale >= 0.1 && rawScale <= 50 ? rawScale : 1;

    try {
      const pdfBuffer = await generateRecipePdfBuffer(recipe, mode, scale);
      const slug = buildSafeFilenameSlug(recipe.title);
      const suffix = mode === 'compact' ? 'helytakarekos' : 'fenykepes';
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${slug}-${suffix}-v${recipe.version}.pdf"`
      );
      res.send(pdfBuffer);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Nem sikerült elkészíteni a nyomtatható PDF-et.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/recipes', (req: Request, res: Response) => {
    try {
      const created = createRecipe(req.body ?? {});
      res.status(201).json(created);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Hiba a recept mentésekor.';
      res.status(400).json({ error: message });
    }
  });

  app.put('/api/recipes/:id', (req: Request, res: Response) => {
    const id = parseIdParam(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Érvénytelen recept azonosító.' });
      return;
    }
    try {
      const updated = updateRecipe(id, req.body ?? {});
      if (!updated) {
        res.status(404).json({ error: 'A recept nem található.' });
        return;
      }
      res.json(updated);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Hiba a recept frissítésekor.';
      res.status(400).json({ error: message });
    }
  });

  app.patch('/api/recipes/:id/rating', (req: Request, res: Response) => {
    const id = parseIdParam(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Érvénytelen recept azonosító.' });
      return;
    }
    const rating = Number(req.body?.rating);
    if (!Number.isFinite(rating) || rating < 0 || rating > 5) {
      res.status(400).json({ error: 'Az értékelés 0 és 5 közötti szám lehet.' });
      return;
    }
    const updated = updateRecipeRating(id, rating);
    if (!updated) {
      res.status(404).json({ error: 'A recept nem található.' });
      return;
    }
    res.json(updated);
  });

  app.delete('/api/recipes/:id', (req: Request, res: Response) => {
    const id = parseIdParam(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Érvénytelen recept azonosító.' });
      return;
    }
    const deleted = deleteRecipe(id);
    if (!deleted) {
      res.status(404).json({ error: 'A recept nem található.' });
      return;
    }
    res.json({ deleted: true, id });
  });

  // --- TAG MANAGEMENT ---
  app.get('/api/tags', (_req: Request, res: Response) => {
    res.json(listTags());
  });

  app.post('/api/tags', (req: Request, res: Response) => {
    try {
      const name = typeof req.body?.name === 'string' ? req.body.name : '';
      const tag = createTag(name);
      res.status(201).json(tag);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Hiba a címke létrehozásakor.';
      res.status(400).json({ error: message });
    }
  });

  app.put('/api/tags/:id', (req: Request, res: Response) => {
    const id = parseIdParam(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Érvénytelen címke azonosító.' });
      return;
    }
    try {
      const name = typeof req.body?.name === 'string' ? req.body.name : '';
      const updated = renameTag(id, name);
      if (!updated) {
        res.status(404).json({ error: 'A címke nem található.' });
        return;
      }
      res.json(updated);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Hiba a címke átnevezésekor.';
      res.status(400).json({ error: message });
    }
  });

  app.delete('/api/tags/:id', (req: Request, res: Response) => {
    const id = parseIdParam(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Érvénytelen címke azonosító.' });
      return;
    }
    const deleted = deleteTag(id);
    if (!deleted) {
      res.status(404).json({ error: 'A címke nem található.' });
      return;
    }
    res.json({ deleted: true, id });
  });

  // --- PHOTO UPLOAD ---
  app.post('/api/upload/image', imageUpload.single('image'), (req: Request, res: Response) => {
    if (!req.file) {
      res.status(400).json({ error: 'Nem érkezett képfájl.' });
      return;
    }
    res.status(201).json({ imageUrl: `/uploads/${req.file.filename}` });
  });

  // --- COMPLETE DATABASE EXPORT / IMPORT (JSON & EXCEL .xlsx WITH OPTIONAL EMBEDDED IMAGES) ---
  const sendJsonBackup = (req: Request, res: Response) => {
    const includeImages =
      req.query.includeImages !== '0' && req.query.includeImages !== 'false';
    const recipes = listRecipes();
    const tags = listTags();

    let embeddedImageCount = 0;
    const exportedRecipes = recipes.map((recipe) => {
      if (!includeImages || !recipe.imageUrl) {
        return recipe;
      }
      const img = readLocalImageForExport(recipe.imageUrl);
      if (!img) {
        return recipe;
      }
      embeddedImageCount++;
      return {
        ...recipe,
        imageData: img.dataUrl,
      };
    });

    const payload = {
      exportedAt: new Date().toISOString(),
      appVersion: APP_VERSION,
      formatVersion: 3,
      includesImages: includeImages,
      embeddedImageCount,
      tags: tags.map((t) => t.name),
      recipes: exportedRecipes,
    };
    const suffix = includeImages ? '-kepekkel' : '';
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="recepttar-adatbazis-${APP_VERSION}${suffix}.json"`
    );
    res.json(payload);
  };

  app.get('/api/export', sendJsonBackup);
  app.get('/api/export/json', sendJsonBackup);

  app.get('/api/export/excel', async (req: Request, res: Response) => {
    try {
      const includeImages =
        req.query.includeImages !== '0' && req.query.includeImages !== 'false';
      const recipes = listRecipes();
      const tags = listTags();
      const buffer = await generateDatabaseExcelBuffer(
        recipes,
        tags,
        APP_VERSION,
        includeImages
      );
      const suffix = includeImages ? '-kepekkel' : '';
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="recepttar-adatbazis-${APP_VERSION}${suffix}.xlsx"`
      );
      res.send(buffer);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Nem sikerült elkészíteni az Excel exportot.';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/export/excel-template', async (_req: Request, res: Response) => {
    try {
      const buffer = await generateExcelTemplateBuffer(APP_VERSION);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="recepttar-import-sablon.xlsx"'
      );
      res.send(buffer);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Nem sikerült elkészíteni az Excel sablont.';
      res.status(500).json({ error: message });
    }
  });

  const handleJsonImport = (req: Request, res: Response) => {
    const mode = req.body?.mode === 'replace' ? 'replace' : 'merge';
    const rawData = req.body?.data ?? req.body;
    const rawRecipes = Array.isArray(rawData?.recipes)
      ? rawData.recipes
      : Array.isArray(rawData)
      ? rawData
      : null;

    const incomingTags: string[] = Array.isArray(rawData?.tags)
      ? rawData.tags.map((t: unknown) =>
          typeof t === 'string'
            ? t
            : typeof (t as { name?: unknown })?.name === 'string'
            ? String((t as { name: string }).name)
            : ''
        )
      : [];

    if (!rawRecipes || (rawRecipes.length === 0 && incomingTags.length === 0)) {
      res.status(400).json({ error: 'Érvénytelen vagy üres JSON mentési fájl.' });
      return;
    }

    try {
      let importedImages = 0;
      const incomingRecipes = rawRecipes.map((item: Record<string, unknown>) => {
        if (!item || typeof item !== 'object') return item;
        const candidateDataUrl =
          typeof item.imageData === 'string' && item.imageData.trim()
            ? item.imageData
            : typeof item.imageUrl === 'string' && item.imageUrl.trim().startsWith('data:image/')
            ? item.imageUrl
            : null;

        if (candidateDataUrl) {
          const savedPath = saveDataUrlImageToUploads(candidateDataUrl);
          if (savedPath) {
            importedImages++;
            return { ...item, imageUrl: savedPath };
          }
        }
        return item;
      });

      const summary = importDatabaseBackup(incomingRecipes, incomingTags, mode);
      res.status(201).json({ ...summary, importedImages });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Hiba a JSON adatbázis importálásakor.';
      res.status(400).json({ error: message });
    }
  };

  app.post('/api/import/backup', handleJsonImport);
  app.post('/api/import/json', handleJsonImport);

  app.post(
    '/api/import/excel',
    excelUpload.single('file'),
    async (req: Request, res: Response) => {
      if (!req.file) {
        res.status(400).json({ error: 'Tölts fel egy .xlsx Excel fájlt.' });
        return;
      }
      const mode = req.body?.mode === 'replace' ? 'replace' : 'merge';
      try {
        const { recipes, tags, importedImages } = await parseRecipesFromExcelBuffer(
          req.file.buffer
        );
        if (recipes.length === 0 && tags.length === 0) {
          res.status(400).json({ error: 'Nem található importálható recept az Excel fájlban.' });
          return;
        }
        const summary = importDatabaseBackup(recipes, tags, mode);
        res.status(201).json({ ...summary, importedImages });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Nem sikerült feldolgozni az Excel fájlt.';
        res.status(400).json({ error: message });
      }
    }
  );

  // Multer & API error handler
  app.use((err: Error, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof multer.MulterError) {
      res.status(400).json({ error: `Feltöltési hiba: ${err.message}` });
      return;
    }
    if (err) {
      res.status(400).json({ error: err.message });
      return;
    }
    next();
  });

  // Mount Vite in dev or serve static dist/ in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ReceptTár ${APP_VERSION} szerver fut: http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Szerver indítási hiba:', err);
  process.exit(1);
});
