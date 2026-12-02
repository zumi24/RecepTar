import dns from 'dns/promises';
import net from 'net';

const MAX_REDIRECTS = 3;
const FETCH_TIMEOUT_MS = 10000;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024; // 2 MB

function isPrivateOrReservedIPv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && parts[2] === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmark
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function isPrivateOrReservedIPv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === '::1' || normalized === '::') return true;
  if (normalized.startsWith('::ffff:')) {
    const mappedV4 = normalized.slice(7);
    if (net.isIPv4(mappedV4)) {
      return isPrivateOrReservedIPv4(mappedV4);
    }
  }
  // Unique local fc00::/7 (fc.. or fd..), link-local fe80::/10 (fe8.. - feb..), multicast ff00::/8
  if (
    normalized.startsWith('fc') ||
    normalized.startsWith('fd') ||
    normalized.startsWith('fe8') ||
    normalized.startsWith('fe9') ||
    normalized.startsWith('fea') ||
    normalized.startsWith('feb') ||
    normalized.startsWith('ff')
  ) {
    return true;
  }
  return false;
}

function isBlockedIp(address: string): boolean {
  const ipVersion = net.isIP(address);
  if (ipVersion === 4) return isPrivateOrReservedIPv4(address);
  if (ipVersion === 6) return isPrivateOrReservedIPv6(address);
  return true;
}

async function assertPublicHttpUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Érvénytelen webcím formátum.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Csak http:// és https:// webcímek tölthetők be.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('Hitelesítési adatokat tartalmazó URL nem engedélyezett.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('Helyi vagy belső hálózati cím nem kérhető le.');
  }

  if (net.isIP(host)) {
    if (isBlockedIp(host)) {
      throw new Error('Belső vagy fenntartott IP-cím nem kérhető le.');
    }
    return parsed;
  }

  let addresses: Array<{ address: string; family: number }>;
  try {
    addresses = await dns.lookup(host, { all: true });
  } catch {
    throw new Error('A megadott domain név nem oldható fel.');
  }

  if (!addresses.length) {
    throw new Error('A megadott domain névhez nem tartozik elérhető IP-cím.');
  }

  for (const entry of addresses) {
    if (isBlockedIp(entry.address)) {
      throw new Error('A webcím belső hálózati címre mutat, a lekérés megtagadva.');
    }
  }

  return parsed;
}

export async function safeFetchRecipePage(rawUrl: string): Promise<{
  finalUrl: string;
  html: string;
}> {
  let currentUrl = await assertPublicHttpUrl(rawUrl);

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
      const response = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; ReceptTarBot/1.0)',
          Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5',
          'Accept-Language': 'hu-HU,hu;q=0.9,en;q=0.8',
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location || hop === MAX_REDIRECTS) {
          throw new Error('Túl sok átirányítás a megadott oldalon.');
        }
        const nextUrl = new URL(location, currentUrl).toString();
        currentUrl = await assertPublicHttpUrl(nextUrl);
        continue;
      }

      if (!response.ok) {
        throw new Error(`Az oldal nem érhető el (HTTP ${response.status}).`);
      }

      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      if (
        !contentType.includes('text/html') &&
        !contentType.includes('application/xhtml') &&
        !contentType.includes('text/plain')
      ) {
        throw new Error('A megadott URL nem weboldalra mutat.');
      }

      const reader = response.body?.getReader();
      if (!reader) {
        const text = await response.text();
        return { finalUrl: currentUrl.toString(), html: text.slice(0, MAX_RESPONSE_BYTES) };
      }

      const chunks: Uint8Array[] = [];
      let totalBytes = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > MAX_RESPONSE_BYTES) {
            await reader.cancel();
            break;
          }
          chunks.push(value);
        }
      }

      const merged = Buffer.concat(chunks);
      return {
        finalUrl: currentUrl.toString(),
        html: merged.toString('utf-8'),
      };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error('Időtúllépés a weboldal letöltése közben.');
      }
      throw err;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  throw new Error('Nem sikerült letölteni a weboldalt.');
}

export function sanitizeUrlField(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

export function sanitizeImageUrlField(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (
    (trimmed.startsWith('/uploads/') || trimmed.startsWith('/src/assets/')) &&
    !trimmed.includes('..')
  ) {
    return trimmed;
  }
  return sanitizeUrlField(trimmed);
}
