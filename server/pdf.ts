import fs from 'fs';
import path from 'path';
import PDFDocument from 'pdfkit';
import type { PrintMode, Recipe } from '../src/types/recipe.ts';
import {
  formatScaledAmount,
  formatScaledServings,
  scaleIngredientLine,
} from '../src/utils/scaling.ts';

const FONT_PATHS = {
  sans: '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
  sansBold: '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  serifBold: '/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf',
};

const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
const ASSETS_IMAGES_DIR = path.resolve(process.cwd(), 'src', 'assets', 'images');
const DIST_ASSETS_IMAGES_DIR = path.resolve(process.cwd(), 'dist', 'src', 'assets', 'images');

function resolveLocalImagePath(imageUrl: string): string | null {
  if (!imageUrl || imageUrl.includes('..')) return null;

  if (imageUrl.startsWith('/uploads/')) {
    const filename = path.basename(imageUrl);
    if (!/^[a-f0-9-]+\.(jpg|jpeg|png)$/i.test(filename)) return null;
    const candidate = path.resolve(UPLOADS_DIR, filename);
    if (candidate.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(candidate)) {
      return candidate;
    }
    return null;
  }

  if (imageUrl.startsWith('/src/assets/images/')) {
    const filename = path.basename(imageUrl);
    if (!/^[a-zA-Z0-9._-]+\.(jpg|jpeg|png)$/i.test(filename)) return null;

    for (const baseDir of [ASSETS_IMAGES_DIR, DIST_ASSETS_IMAGES_DIR]) {
      const candidate = path.resolve(baseDir, filename);
      if (candidate.startsWith(baseDir + path.sep) && fs.existsSync(candidate)) {
        return candidate;
      }
    }
  }

  return null;
}

export function generateRecipePdfBuffer(
  recipe: Recipe,
  mode: PrintMode,
  multiplier: number
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const isCompact = mode === 'compact';
    const margin = isCompact ? 34 : 44;

    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: margin, bottom: margin, left: margin, right: margin },
      info: {
        Title: recipe.title,
        Author: recipe.source || 'ReceptTár',
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const hasDejaVuSans = fs.existsSync(FONT_PATHS.sans);
    const hasDejaVuSansBold = fs.existsSync(FONT_PATHS.sansBold);
    const hasDejaVuSerifBold = fs.existsSync(FONT_PATHS.serifBold);

    if (hasDejaVuSans) doc.registerFont('Body', FONT_PATHS.sans);
    if (hasDejaVuSansBold) doc.registerFont('BodyBold', FONT_PATHS.sansBold);
    if (hasDejaVuSerifBold) doc.registerFont('Display', FONT_PATHS.serifBold);

    const fBody = hasDejaVuSans ? 'Body' : 'Helvetica';
    const fBold = hasDejaVuSansBold ? 'BodyBold' : 'Helvetica-Bold';
    const fDisplay = hasDejaVuSerifBold ? 'Display' : fBold;

    const pageWidth = doc.page.width - margin * 2;
    const scaledServings = formatScaledServings(recipe.servings, multiplier);
    const scaleNote =
      Math.abs(multiplier - 1) > 0.001 ? `${formatScaledAmount(multiplier)}× adagolás` : '';

    const metaParts = [
      recipe.prepTime ? `Idő: ${recipe.prepTime}` : '',
      scaledServings ? `Adag: ${scaledServings}` : '',
      scaleNote,
      recipe.source ? `Forrás: ${recipe.source}` : '',
      recipe.rating > 0 ? `Értékelés: ${recipe.rating}/5` : '',
      `Verzió: v${recipe.version}`,
    ].filter(Boolean);

    // Header
    doc
      .font(fDisplay)
      .fontSize(isCompact ? 16 : 21)
      .fillColor('#141715')
      .text(recipe.title, margin, doc.y, { width: pageWidth });

    if (metaParts.length > 0) {
      doc
        .moveDown(0.25)
        .font(fBody)
        .fontSize(isCompact ? 8.2 : 9.2)
        .fillColor('#4B5550')
        .text(metaParts.join('  ·  '), { width: pageWidth });
    }

    if (!isCompact && recipe.description) {
      doc
        .moveDown(0.45)
        .font(fBody)
        .fontSize(9.8)
        .fillColor('#37413C')
        .text(recipe.description, { width: pageWidth, lineGap: 2 });
    }

    doc.moveDown(isCompact ? 0.4 : 0.65);
    const dividerY = doc.y;
    doc
      .moveTo(margin, dividerY)
      .lineTo(margin + pageWidth, dividerY)
      .strokeColor(isCompact ? '#141715' : '#D5DBD8')
      .lineWidth(isCompact ? 1 : 0.75)
      .stroke();
    doc.y = dividerY + (isCompact ? 10 : 14);

    // Optional Photo (only in photo mode)
    if (!isCompact && recipe.imageUrl) {
      const localImgPath = resolveLocalImagePath(recipe.imageUrl);
      if (localImgPath) {
        try {
          const imgHeight = 195;
          doc.image(localImgPath, margin, doc.y, {
            fit: [pageWidth, imgHeight],
            align: 'center',
          });
          doc.y += imgHeight + 14;
        } catch {
          // Skip unreadable image formats gracefully
        }
      }
    }

    if (isCompact) {
      // Compact ink-saving two-column layout
      const gap = 18;
      const leftWidth = Math.round(pageWidth * 0.36);
      const rightWidth = pageWidth - leftWidth - gap;
      const rightX = margin + leftWidth + gap;
      const startY = doc.y;

      // Left column: Ingredients
      doc.font(fBold).fontSize(9).fillColor('#141715').text('HOZZÁVALÓK', margin, startY, {
        width: leftWidth,
      });
      const leftRuleY = doc.y + 2;
      doc
        .moveTo(margin, leftRuleY)
        .lineTo(margin + leftWidth, leftRuleY)
        .strokeColor('#D1D5D3')
        .lineWidth(0.6)
        .stroke();
      doc.y = leftRuleY + 6;

      for (const line of recipe.ingredients) {
        const parsed = scaleIngredientLine(line, multiplier);
        const isSection = !parsed.scaled && line.trim().endsWith(':');
        if (isSection) {
          doc
            .moveDown(0.35)
            .font(fBold)
            .fontSize(8.5)
            .fillColor('#1F5E4B')
            .text(line, margin, doc.y, { width: leftWidth });
        } else {
          const textLine = parsed.scaled
            ? `• ${parsed.quantity} ${parsed.rest}`.trim()
            : `• ${parsed.rest}`;
          doc
            .font(fBody)
            .fontSize(8.5)
            .fillColor('#141715')
            .text(textLine, margin, doc.y, { width: leftWidth, lineGap: 1.5 });
          doc.moveDown(0.18);
        }
      }
      const leftEndY = doc.y;

      // Right column: Instructions
      doc.font(fBold).fontSize(9).fillColor('#141715').text('ELKÉSZÍTÉS', rightX, startY, {
        width: rightWidth,
      });
      const rightRuleY = doc.y + 2;
      doc
        .moveTo(rightX, rightRuleY)
        .lineTo(rightX + rightWidth, rightRuleY)
        .strokeColor('#D1D5D3')
        .lineWidth(0.6)
        .stroke();
      doc.y = rightRuleY + 6;

      recipe.instructions.forEach((step, idx) => {
        doc
          .font(fBody)
          .fontSize(8.6)
          .fillColor('#141715')
          .text(`${idx + 1}. ${step}`, rightX, doc.y, { width: rightWidth, lineGap: 2 });
        doc.moveDown(0.35);
      });
      const rightEndY = doc.y;

      doc.y = Math.max(leftEndY, rightEndY) + 10;
    } else {
      // Photo mode: spacious single-flow sections
      doc.font(fBold).fontSize(11.5).fillColor('#141715').text('Hozzávalók', margin, doc.y);
      doc.moveDown(0.35);

      for (const line of recipe.ingredients) {
        const parsed = scaleIngredientLine(line, multiplier);
        const isSection = !parsed.scaled && line.trim().endsWith(':');
        if (isSection) {
          doc
            .moveDown(0.4)
            .font(fBold)
            .fontSize(9.8)
            .fillColor('#1F5E4B')
            .text(line, margin, doc.y, { width: pageWidth });
          doc.moveDown(0.15);
        } else {
          const textLine = parsed.scaled
            ? `•  ${parsed.quantity} ${parsed.rest}`.trim()
            : `•  ${parsed.rest}`;
          doc
            .font(fBody)
            .fontSize(9.8)
            .fillColor('#1F2421')
            .text(textLine, margin + 6, doc.y, { width: pageWidth - 6, lineGap: 2 });
          doc.moveDown(0.2);
        }
      }

      doc.moveDown(0.75);
      doc.font(fBold).fontSize(11.5).fillColor('#141715').text('Elkészítés', margin, doc.y);
      doc.moveDown(0.4);

      recipe.instructions.forEach((step, idx) => {
        doc
          .font(fBody)
          .fontSize(9.8)
          .fillColor('#1F2421')
          .text(`${idx + 1}.  ${step}`, margin, doc.y, { width: pageWidth, lineGap: 2.5 });
        doc.moveDown(0.45);
      });
    }

    // Notes
    if (recipe.notes) {
      doc.moveDown(0.3);
      const notesRuleY = doc.y;
      doc
        .moveTo(margin, notesRuleY)
        .lineTo(margin + pageWidth, notesRuleY)
        .strokeColor('#E5E8E6')
        .lineWidth(0.6)
        .stroke();
      doc.y = notesRuleY + 8;

      doc
        .font(fBold)
        .fontSize(isCompact ? 8.4 : 9.5)
        .fillColor('#141715')
        .text('Megjegyzés: ', margin, doc.y, { continued: true, width: pageWidth });
      doc
        .font(fBody)
        .fillColor('#4B5550')
        .text(recipe.notes, { lineGap: 2 });
    }

    // Tags / Source URL footer
    if (recipe.tags.length > 0 || recipe.sourceUrl) {
      doc.moveDown(0.6);
      const footerLine = [recipe.tags.join(' · '), recipe.sourceUrl].filter(Boolean).join('   |   ');
      doc
        .font(fBody)
        .fontSize(7.8)
        .fillColor('#646D68')
        .text(footerLine, margin, doc.y, { width: pageWidth });
    }

    doc.end();
  });
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function generatePrintableRecipeHtml(
  recipe: Recipe,
  mode: PrintMode,
  multiplier: number
): string {
  const isCompact = mode === 'compact';
  const scaledServings = formatScaledServings(recipe.servings, multiplier);
  const scaleNote =
    Math.abs(multiplier - 1) > 0.001 ? `${formatScaledAmount(multiplier)}× adagolás` : '';

  const metaParts = [
    recipe.prepTime ? `Idő: ${recipe.prepTime}` : '',
    scaledServings ? `Adag: ${scaledServings}` : '',
    scaleNote,
    recipe.source ? `Forrás: ${recipe.source}` : '',
    recipe.rating > 0 ? `Értékelés: ${recipe.rating}/5` : '',
    `Verzió: v${recipe.version}`,
  ].filter(Boolean);

  const safeImg =
    !isCompact &&
    recipe.imageUrl &&
    (recipe.imageUrl.startsWith('/uploads/') ||
      recipe.imageUrl.startsWith('/src/assets/') ||
      recipe.imageUrl.startsWith('https://') ||
      recipe.imageUrl.startsWith('http://'))
      ? recipe.imageUrl
      : '';

  const ingredientsHtml = recipe.ingredients
    .map((line) => {
      const parsed = scaleIngredientLine(line, multiplier);
      const isSection = !parsed.scaled && line.trim().endsWith(':');
      if (isSection) {
        return `<li class="section-head">${escapeHtml(line)}</li>`;
      }
      const qty = parsed.scaled
        ? `<strong class="qty">${escapeHtml(parsed.quantity)}</strong> `
        : '';
      return `<li><span class="bullet">•</span><span>${qty}${escapeHtml(parsed.rest)}</span></li>`;
    })
    .join('\n');

  const instructionsHtml = recipe.instructions
    .map(
      (step, idx) =>
        `<li class="step"><span class="step-num">${idx + 1}.</span><span>${escapeHtml(step)}</span></li>`
    )
    .join('\n');

  return `<!doctype html>
<html lang="hu">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(recipe.title)} — Nyomtatás</title>
  <style>
    @page { size: A4 portrait; margin: ${isCompact ? '12mm 13mm' : '15mm 16mm'}; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 24px 16px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: #141715;
      background: #f5f6f5;
      font-size: ${isCompact ? '9.5pt' : '10.5pt'};
      line-height: ${isCompact ? '1.38' : '1.52'};
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .toolbar {
      max-width: 780px;
      margin: 0 auto 16px;
      padding: 12px 16px;
      background: #ffffff;
      border: 1px solid #dce2de;
      border-radius: 10px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      font-size: 13px;
    }
    .toolbar-actions { display: flex; gap: 8px; flex-wrap: wrap; }
    .btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 8px 14px;
      border-radius: 8px;
      font-size: 12px;
      font-weight: 600;
      text-decoration: none;
      cursor: pointer;
      border: 1px solid #d4dbd7;
      background: #ffffff;
      color: #141715;
    }
    .btn-primary {
      background: #1f5e4b;
      border-color: #1f5e4b;
      color: #ffffff;
    }
    .sheet {
      max-width: 780px;
      margin: 0 auto;
      background: #ffffff;
      border: 1px solid #e2e6e3;
      border-radius: 8px;
      padding: ${isCompact ? '24px 28px' : '32px 36px'};
    }
    header {
      border-bottom: ${isCompact ? '1.5px solid #141715' : '1px solid #dde2df'};
      padding-bottom: ${isCompact ? '8px' : '14px'};
      margin-bottom: ${isCompact ? '12px' : '18px'};
    }
    h1 {
      margin: 0;
      font-family: Georgia, "Times New Roman", serif;
      font-size: ${isCompact ? '16pt' : '22pt'};
      line-height: 1.2;
    }
    .meta {
      margin-top: 6px;
      font-size: ${isCompact ? '8.5pt' : '9.5pt'};
      color: #4b5550;
    }
    .desc { margin: 10px 0 0; color: #4b5550; font-size: 10pt; }
    .photo-wrap {
      margin-bottom: 18px;
      border-radius: 8px;
      overflow: hidden;
      border: 1px solid #e5e8e6;
      break-inside: avoid;
    }
    .photo-wrap img {
      display: block;
      width: 100%;
      max-height: 245px;
      object-fit: cover;
    }
    .columns {
      display: grid;
      grid-template-columns: ${isCompact ? '1fr 1.65fr' : '1fr 1.5fr'};
      gap: ${isCompact ? '18px' : '26px'};
      align-items: start;
    }
    h2 {
      margin: 0 0 ${isCompact ? '7px' : '10px'};
      padding-bottom: ${isCompact ? '4px' : '6px'};
      border-bottom: 1px solid #d5dbd8;
      font-size: ${isCompact ? '9.5pt' : '11.5pt'};
      ${isCompact ? 'text-transform: uppercase; letter-spacing: 0.04em;' : ''}
    }
    ul, ol { margin: 0; padding: 0; list-style: none; }
    li {
      display: flex;
      align-items: baseline;
      gap: 6px;
      margin-bottom: ${isCompact ? '4px' : '6px'};
    }
    li.section-head {
      display: block;
      font-weight: 700;
      margin-top: 8px;
      margin-bottom: 4px;
      color: #1f5e4b;
    }
    .bullet { color: #7a847e; }
    .qty { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-weight: 700; }
    li.step { gap: 8px; margin-bottom: ${isCompact ? '7px' : '10px'}; break-inside: avoid; }
    .step-num { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-weight: 700; color: #4b5550; min-width: 18px; }
    .notes {
      margin-top: ${isCompact ? '12px' : '18px'};
      padding-top: ${isCompact ? '8px' : '12px'};
      border-top: 1px solid #e5e8e6;
      font-size: ${isCompact ? '8.5pt' : '9.5pt'};
      color: #37413c;
      white-space: pre-line;
      break-inside: avoid;
    }
    footer {
      margin-top: 12px;
      padding-top: 8px;
      border-top: 1px solid #ecefed;
      display: flex;
      justify-content: space-between;
      gap: 12px;
      font-size: 8pt;
      color: #646d68;
    }
    @media print {
      body { background: #ffffff; padding: 0; }
      .toolbar { display: none !important; }
      .sheet { border: 0; border-radius: 0; padding: 0; max-width: none; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <span><strong>ReceptTár</strong> · ${isCompact ? 'Fénykép nélkül (helytakarékos)' : 'Fényképes receptlap'}</span>
    <div class="toolbar-actions">
      <a class="btn" href="?mode=${isCompact ? 'photo' : 'compact'}&scale=${encodeURIComponent(String(multiplier))}">
        Váltás: ${isCompact ? 'Fényképes nézetre' : 'Helytakarékos szövegesre'}
      </a>
      <button type="button" class="btn btn-primary" onclick="window.print()">Nyomtatás (Ctrl+P)</button>
    </div>
  </div>
  <article class="sheet">
    <header>
      <h1>${escapeHtml(recipe.title)}</h1>
      ${
        metaParts.length > 0
          ? `<div class="meta">${metaParts.map(escapeHtml).join(' &nbsp;·&nbsp; ')}</div>`
          : ''
      }
      ${!isCompact && recipe.description ? `<p class="desc">${escapeHtml(recipe.description)}</p>` : ''}
    </header>
    ${
      safeImg
        ? `<div class="photo-wrap"><img src="${escapeHtml(safeImg)}" alt="${escapeHtml(recipe.title)}" referrerpolicy="no-referrer" /></div>`
        : ''
    }
    <div class="columns">
      <section>
        <h2>Hozzávalók</h2>
        <ul>${ingredientsHtml}</ul>
      </section>
      <section>
        <h2>Elkészítés</h2>
        <ol>${instructionsHtml}</ol>
      </section>
    </div>
    ${
      recipe.notes
        ? `<div class="notes"><strong>Megjegyzés:</strong> ${escapeHtml(recipe.notes)}</div>`
        : ''
    }
    ${
      recipe.tags.length > 0 || recipe.sourceUrl
        ? `<footer><span>${escapeHtml(recipe.tags.join(' · '))}</span><span>${escapeHtml(recipe.sourceUrl)}</span></footer>`
        : ''
    }
  </article>
  <script>
    window.addEventListener('load', function () {
      setTimeout(function () {
        try { window.print(); } catch (e) {}
      }, 250);
    });
  </script>
</body>
</html>`;
}
