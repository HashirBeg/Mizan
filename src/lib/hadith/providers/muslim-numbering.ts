import { ProviderRequestError, fetchJson, providerTimeoutMs } from './http';

/**
 * Fawaz Ahmed's Muslim edition numbers narrations sequentially (1..7563),
 * while the standard reference used by Sunnah.com, Kafela and printed editions
 * is the "arabicnumber" (e.g. 8.01 -> 8a, 8.02 -> 8b, 223 -> 223). UmmahAPI
 * serves the same sequential Fawaz numbering. Mizan normalizes Muslim
 * references to the standard form so all three providers reconcile.
 */

type RawNumberedHadith = {
  hadithnumber?: string | number | null;
  arabicnumber?: string | number | null;
};

export interface MuslimNumberMaps {
  standardToSource: Map<string, string>;
  sourceToStandard: Map<string, string>;
}

interface MuslimNumberState {
  maps?: MuslimNumberMaps | null;
  promise?: Promise<MuslimNumberMaps | null> | null;
}

const DEFAULT_FAWAZ_BASE_URL = 'https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1';
const LABEL = 'Fawaz Ahmed Muslim numbering metadata';

const globalForMuslimNumbering = globalThis as unknown as {
  __mizanMuslimNumbering?: MuslimNumberState;
};

function state(): MuslimNumberState {
  if (!globalForMuslimNumbering.__mizanMuslimNumbering) {
    globalForMuslimNumbering.__mizanMuslimNumbering = {};
  }
  return globalForMuslimNumbering.__mizanMuslimNumbering;
}

function fawazBaseUrl(): string {
  return (process.env.FAWAZ_HADITH_API_BASE_URL || DEFAULT_FAWAZ_BASE_URL).replace(/\/+$/, '');
}

function stripLeadingZeros(value: string): string {
  return value.replace(/^0+(?=\d)/, '');
}

/**
 * Converts a Fawaz "arabicnumber" value (e.g. "8.01", "223", 8.02) into the
 * standard Muslim reference number ("8a", "223", "8b"). Returns null when the
 * value is absent or not mappable.
 */
export function arabicNumberToStandard(
  value: string | number | null | undefined,
): string | null {
  if (value == null) return null;
  const raw = String(value).trim();
  if (!raw) return null;
  if (/^\d+[a-zA-Z]?$/.test(raw)) {
    const match = raw.match(/^(\d+)([a-zA-Z]?)$/) as RegExpMatchArray;
    return `${stripLeadingZeros(match[1])}${match[2].toLowerCase()}`;
  }
  const decimal = raw.match(/^(\d+)\.(\d+)$/);
  if (!decimal) return null;
  const base = stripLeadingZeros(decimal[1]);
  const fraction = Number.parseInt(decimal[2], 10);
  if (!Number.isFinite(fraction) || fraction < 1 || fraction > 26) return null;
  return `${base}${String.fromCharCode(96 + fraction)}`;
}

/**
 * Normalizes user/provider reference numbers for Sahih Muslim into the
 * compact standard form: "8 a" -> "8a", "8.01" -> "8a", "8A" -> "8a".
 */
export function normalizeStandardMuslimRef(
  value: string | number | null | undefined,
): string | null {
  if (value == null) return null;
  const raw = String(value).trim().toLowerCase().replace(/\s+/g, '');
  if (!raw) return null;
  if (/^\d+[a-z]?$/.test(raw)) {
    const match = raw.match(/^(\d+)([a-z]?)$/) as RegExpMatchArray;
    return `${stripLeadingZeros(match[1])}${match[2]}`;
  }
  return arabicNumberToStandard(raw);
}

function buildMaps(rawHadiths: RawNumberedHadith[] | null | undefined): MuslimNumberMaps {
  const standardToSource = new Map<string, string>();
  const sourceToStandard = new Map<string, string>();
  for (const raw of Array.isArray(rawHadiths) ? rawHadiths : []) {
    const source = raw?.hadithnumber != null ? String(raw.hadithnumber).trim() : '';
    if (!source) continue;
    const standard = arabicNumberToStandard(raw?.arabicnumber);
    if (!standard) continue;
    if (!standardToSource.has(standard)) standardToSource.set(standard, source);
    if (!sourceToStandard.has(source)) sourceToStandard.set(source, standard);
  }
  return { standardToSource, sourceToStandard };
}

/**
 * Registers maps built from an already-downloaded eng-muslim edition so other
 * providers do not need to fetch the full edition again.
 */
export function primeMuslimNumberMaps(
  rawHadiths: RawNumberedHadith[] | null | undefined,
): MuslimNumberMaps {
  const maps = buildMaps(rawHadiths);
  if (maps.standardToSource.size > 0) {
    const current = state();
    current.maps = maps;
    current.promise = null;
  }
  return maps;
}

async function fetchMuslimEdition(): Promise<{ hadiths?: RawNumberedHadith[] | null } | null> {
  const base = `${fawazBaseUrl()}/editions/eng-muslim`;
  const timeoutMs = Math.min(providerTimeoutMs(), 15000);
  try {
    return await fetchJson<{ hadiths?: RawNumberedHadith[] | null }>(`${base}.min.json`, {
      providerLabel: LABEL,
      timeoutMs,
    });
  } catch (error) {
    if (error instanceof ProviderRequestError && error.kind === 'timeout') return null;
    try {
      return await fetchJson<{ hadiths?: RawNumberedHadith[] | null }>(`${base}.json`, {
        providerLabel: LABEL,
        timeoutMs,
      });
    } catch {
      return null;
    }
  }
}

export async function loadMuslimNumberMaps(): Promise<MuslimNumberMaps | null> {
  const current = state();
  if (current.maps) return current.maps;
  if (current.promise) return current.promise;

  const promise = (async () => {
    const edition = await fetchMuslimEdition();
    if (!edition) return null;
    const maps = buildMaps(edition.hadiths);
    if (maps.standardToSource.size > 0) current.maps = maps;
    return maps.standardToSource.size > 0 ? maps : null;
  })();

  current.promise = promise;
  try {
    return await promise;
  } finally {
    if (current.promise === promise) current.promise = null;
  }
}

export async function standardMuslimToSource(
  standard: string | null | undefined,
): Promise<string | null> {
  const normalized = normalizeStandardMuslimRef(standard);
  if (!normalized) return null;
  const maps = await loadMuslimNumberMaps();
  return maps?.standardToSource.get(normalized) ?? null;
}

export async function sourceMuslimToStandard(
  source: string | null | undefined,
): Promise<string | null> {
  if (source == null) return null;
  const key = String(source).trim();
  if (!key) return null;
  const maps = await loadMuslimNumberMaps();
  return maps?.sourceToStandard.get(key) ?? null;
}
