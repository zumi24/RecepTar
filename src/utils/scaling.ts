const UNICODE_FRACTIONS: Record<string, number> = {
  '¼': 0.25,
  '½': 0.5,
  '¾': 0.75,
  '⅐': 1 / 7,
  '⅑': 1 / 9,
  '⅒': 0.1,
  '⅓': 1 / 3,
  '⅔': 2 / 3,
  '⅕': 0.2,
  '⅖': 0.4,
  '⅗': 0.6,
  '⅘': 0.8,
  '⅙': 1 / 6,
  '⅚': 5 / 6,
  '⅛': 0.125,
  '⅜': 0.375,
  '⅝': 0.625,
  '⅞': 0.875,
};

function parseSingleNumber(token: string): number | null {
  const trimmed = token.trim();
  if (!trimmed) return null;

  // Mixed unicode fraction e.g. "1½" or "1 ½"
  const mixedUnicode = trimmed.match(/^(\d+)\s*([¼½¾⅓⅔⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])$/);
  if (mixedUnicode) {
    const whole = parseInt(mixedUnicode[1], 10);
    const frac = UNICODE_FRACTIONS[mixedUnicode[2]] ?? 0;
    return whole + frac;
  }

  // Standalone unicode fraction e.g. "½"
  if (UNICODE_FRACTIONS[trimmed] !== undefined) {
    return UNICODE_FRACTIONS[trimmed];
  }

  // Mixed ASCII fraction e.g. "1 1/2"
  const mixedAscii = trimmed.match(/^(\d+)\s+(\d+)\/(\d+)$/);
  if (mixedAscii) {
    const whole = parseInt(mixedAscii[1], 10);
    const num = parseInt(mixedAscii[2], 10);
    const den = parseInt(mixedAscii[3], 10);
    if (den !== 0) return whole + num / den;
  }

  // Simple ASCII fraction e.g. "1/2"
  const simpleAscii = trimmed.match(/^(\d+)\/(\d+)$/);
  if (simpleAscii) {
    const num = parseInt(simpleAscii[1], 10);
    const den = parseInt(simpleAscii[2], 10);
    if (den !== 0) return num / den;
  }

  // Standard decimal with dot or Hungarian comma e.g. "1,5" or "250"
  const normalized = trimmed.replace(',', '.');
  if (/^\d+(\.\d+)?$/.test(normalized)) {
    return parseFloat(normalized);
  }

  return null;
}

export function formatScaledAmount(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';

  // Exact integer or very close to integer
  if (Math.abs(value - Math.round(value)) < 0.015) {
    return String(Math.round(value));
  }

  const whole = Math.floor(value);
  const frac = value - whole;

  // Nice kitchen fractions for small values (< 10)
  if (value < 10) {
    const niceFractions: Array<[number, string]> = [
      [0.25, '¼'],
      [1 / 3, '⅓'],
      [0.5, '½'],
      [2 / 3, '⅔'],
      [0.75, '¾'],
    ];
    for (const [target, symbol] of niceFractions) {
      if (Math.abs(frac - target) < 0.025) {
        return whole > 0 ? `${whole} ${symbol}` : symbol;
      }
    }
  }

  // Clean rounding with Hungarian decimal comma
  const rounded = value >= 100 ? Math.round(value) : Math.round(value * 100) / 100;
  return String(rounded).replace('.', ',');
}

/**
 * Scales leading quantities (including ranges like "2-3 ek", mixed fractions "1 1/2 dl",
 * decimals "1,5 tk", or unicode fractions "½ csomag") in an ingredient line.
 */
export function scaleIngredientLine(line: string, multiplier: number): {
  quantity: string;
  rest: string;
  scaled: boolean;
} {
  const trimmed = line.trim();
  if (!trimmed) {
    return { quantity: '', rest: '', scaled: false };
  }

  // Section header inside ingredients (e.g. "A tésztához:" or "## Krém")
  if (trimmed.endsWith(':') && !/^\d/.test(trimmed)) {
    return { quantity: '', rest: trimmed, scaled: false };
  }

  // Range pattern at start: e.g. "2-3 ek olaj", "200–250 g liszt", "1,5 - 2 dl tej"
  const rangeRegex =
    /^(\d+\s+\d+\/\d+|\d+\/\d+|\d+\s*[¼½¾⅓⅔⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]|[¼½¾⅓⅔⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]|\d+(?:[.,]\d+)?)\s*[-–]\s*(\d+\s+\d+\/\d+|\d+\/\d+|\d+\s*[¼½¾⅓⅔⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]|[¼½¾⅓⅔⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]|\d+(?:[.,]\d+)?)(\s+.*|[a-zA-ZáéíóöőúüűÁÉÍÓÖŐÚÜŰ].*)?$/;

  const rangeMatch = trimmed.match(rangeRegex);
  if (rangeMatch) {
    const startVal = parseSingleNumber(rangeMatch[1]);
    const endVal = parseSingleNumber(rangeMatch[2]);
    if (startVal !== null && endVal !== null) {
      const scaledStart = formatScaledAmount(startVal * multiplier);
      const scaledEnd = formatScaledAmount(endVal * multiplier);
      return {
        quantity: `${scaledStart}–${scaledEnd}`,
        rest: (rangeMatch[3] || '').trim(),
        scaled: true,
      };
    }
  }

  // Single number pattern at start: e.g. "500 g liszt", "1,5 dl víz", "1/2 tk só", "2db tojás"
  const singleRegex =
    /^(\d+\s+\d+\/\d+|\d+\/\d+|\d+\s*[¼½¾⅓⅔⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]|[¼½¾⅓⅔⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]|\d+(?:[.,]\d+)?)(\s+.*|[a-zA-ZáéíóöőúüűÁÉÍÓÖŐÚÜŰ].*)?$/;

  const singleMatch = trimmed.match(singleRegex);
  if (singleMatch) {
    const baseVal = parseSingleNumber(singleMatch[1]);
    if (baseVal !== null) {
      return {
        quantity: formatScaledAmount(baseVal * multiplier),
        rest: (singleMatch[2] || '').trim(),
        scaled: true,
      };
    }
  }

  return { quantity: '', rest: trimmed, scaled: false };
}

export function formatScaledServings(servings: string, multiplier: number): string {
  const trimmed = servings.trim();
  if (!trimmed) return '';
  if (Math.abs(multiplier - 1) < 0.001) return trimmed;

  const rangeMatch = trimmed.match(/^(\d+(?:[.,]\d+)?)\s*[-–]\s*(\d+(?:[.,]\d+)?)(.*)$/);
  if (rangeMatch) {
    const a = parseFloat(rangeMatch[1].replace(',', '.'));
    const b = parseFloat(rangeMatch[2].replace(',', '.'));
    if (Number.isFinite(a) && Number.isFinite(b)) {
      return `${formatScaledAmount(a * multiplier)}–${formatScaledAmount(b * multiplier)}${rangeMatch[3]}`;
    }
  }

  const singleMatch = trimmed.match(/^(\d+(?:[.,]\d+)?)(.*)$/);
  if (singleMatch) {
    const n = parseFloat(singleMatch[1].replace(',', '.'));
    if (Number.isFinite(n)) {
      return `${formatScaledAmount(n * multiplier)}${singleMatch[2]}`;
    }
  }

  return `${trimmed} (${formatScaledAmount(multiplier)}×)`;
}

/**
 * Extracts a validated 11-character YouTube video ID from standard watch, short, or embed URLs.
 */
export function extractYouTubeId(rawUrl: string): string | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }

    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    let candidate: string | null = null;

    if (host === 'youtu.be') {
      candidate = parsed.pathname.split('/').filter(Boolean)[0] || null;
    } else if (
      host === 'youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'music.youtube.com' ||
      host === 'youtube-nocookie.com'
    ) {
      if (parsed.pathname === '/watch') {
        candidate = parsed.searchParams.get('v');
      } else if (
        parsed.pathname.startsWith('/embed/') ||
        parsed.pathname.startsWith('/shorts/') ||
        parsed.pathname.startsWith('/live/')
      ) {
        candidate = parsed.pathname.split('/')[2] || null;
      }
    }

    if (candidate && /^[a-zA-Z0-9_-]{11}$/.test(candidate)) {
      return candidate;
    }
    return null;
  } catch {
    return null;
  }
}

export function getSafeExternalUrl(rawUrl: string): string | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function getSafeImageUrl(rawUrl: string): string | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith('/uploads/') || trimmed.startsWith('/src/assets/')) {
    return trimmed;
  }
  return getSafeExternalUrl(trimmed);
}

/**
 * Rough minutes parser for sorting recipes by prep/cook time.
 */
export function parseTimeToMinutes(timeStr: string): number {
  if (!timeStr) return Number.MAX_SAFE_INTEGER;
  const lower = timeStr.toLowerCase();
  let total = 0;

  const hourMatch = lower.match(/(\d+(?:[.,]\d+)?)\s*(?:óra|órá|h\b|hr|hour)/);
  if (hourMatch) {
    total += parseFloat(hourMatch[1].replace(',', '.')) * 60;
  }

  const minMatch = lower.match(/(\d+(?:[.,]\d+)?)\s*(?:perc|p\b|min)/);
  if (minMatch) {
    total += parseFloat(minMatch[1].replace(',', '.'));
  }

  if (total === 0) {
    const plain = lower.match(/(\d+)/);
    if (plain) total = parseInt(plain[1], 10);
  }

  return total > 0 ? total : Number.MAX_SAFE_INTEGER;
}
