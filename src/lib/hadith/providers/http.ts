export type ProviderErrorKind =
  | 'timeout'
  | 'network'
  | 'http'
  | 'parse'
  | 'auth'
  | 'rate_limit';

export class ProviderRequestError extends Error {
  readonly kind: ProviderErrorKind;
  readonly status: number | null;
  readonly retryAfter: string | null;
  readonly details: string | null;

  constructor(
    message: string,
    kind: ProviderErrorKind,
    options?: { status?: number | null; retryAfter?: string | null; details?: string | null },
  ) {
    super(message);
    this.name = 'ProviderRequestError';
    this.kind = kind;
    this.status = options?.status ?? null;
    this.retryAfter = options?.retryAfter ?? null;
    this.details = options?.details ?? null;
  }
}

export function providerTimeoutMs(): number {
  const raw = process.env.HADITH_PROVIDER_TIMEOUT_MS;
  const parsed = raw ? Number(raw) : NaN;
  if (Number.isFinite(parsed) && parsed >= 1000 && parsed <= 60000) return parsed;
  return 25000;
}

export interface FetchJsonOptions {
  providerLabel: string;
  timeoutMs?: number;
  headers?: Record<string, string>;
  method?: 'GET' | 'POST';
  body?: string;
}

function clipDetail(value: string): string | null {
  const cleaned = value.replace(/\s+/g, ' ').trim();
  if (!cleaned) return null;
  return cleaned.length > 280 ? `${cleaned.slice(0, 280)}…` : cleaned;
}

export async function fetchJson<T>(url: string, options: FetchJsonOptions): Promise<T> {
  const timeoutMs = options.timeoutMs ?? providerTimeoutMs();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      method: options.method || 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Mizan-Hadith-Verifier/1.0',
        ...(options.headers || {}),
      },
      body: options.body,
      signal: controller.signal,
      cache: 'no-store',
    });

    const rawText = await response.text();
    if (!response.ok) {
      const detail = clipDetail(rawText);
      const retryAfter = response.headers.get('retry-after');
      if (response.status === 401 || response.status === 403) {
        throw new ProviderRequestError(
          `${options.providerLabel} rejected the request (HTTP ${response.status})${detail ? `: ${detail}` : '.'}`,
          'auth',
          { status: response.status, details: detail },
        );
      }
      if (response.status === 429) {
        const retryMessage = retryAfter ? ` Retry after ${retryAfter} second(s).` : '';
        throw new ProviderRequestError(
          `${options.providerLabel} rate limit reached (HTTP 429).${retryMessage}${detail ? ` ${detail}` : ''}`,
          'rate_limit',
          { status: 429, retryAfter, details: detail },
        );
      }
      throw new ProviderRequestError(
        `${options.providerLabel} returned HTTP ${response.status}${detail ? `: ${detail}` : '.'}`,
        'http',
        { status: response.status, details: detail },
      );
    }

    if (!rawText.trim()) {
      throw new ProviderRequestError(`${options.providerLabel} returned an empty response.`, 'parse');
    }
    try {
      return JSON.parse(rawText) as T;
    } catch {
      throw new ProviderRequestError(
        `${options.providerLabel} returned a response that could not be parsed as JSON.`,
        'parse',
      );
    }
  } catch (error) {
    if (error instanceof ProviderRequestError) throw error;
    if (error instanceof Error && error.name === 'AbortError') {
      throw new ProviderRequestError(
        `${options.providerLabel} timed out after ${Math.round(timeoutMs / 100) / 10}s.`,
        'timeout',
      );
    }
    const message = error instanceof Error ? error.message : 'Unknown network error';
    throw new ProviderRequestError(`${options.providerLabel} could not be reached: ${message}`, 'network');
  } finally {
    clearTimeout(timer);
  }
}

export function describeProviderError(error: unknown, providerLabel: string): {
  status: 'unavailable' | 'timeout' | 'error';
  message: string;
  notes: string[];
} {
  if (error instanceof ProviderRequestError) {
    if (error.kind === 'timeout') {
      return { status: 'timeout', message: error.message, notes: [] };
    }
    if (error.kind === 'auth' || error.kind === 'rate_limit') {
      return { status: 'unavailable', message: error.message, notes: [] };
    }
    return { status: 'error', message: error.message, notes: [] };
  }
  const message = error instanceof Error ? error.message : String(error);
  return {
    status: 'error',
    message: `${providerLabel} failed with an unexpected error: ${message}`,
    notes: [],
  };
}

export function truncateQuery(text: string, maxLength: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxLength) return trimmed;
  const slice = trimmed.slice(0, maxLength);
  const lastSpace = slice.lastIndexOf(' ');
  return (lastSpace > maxLength * 0.6 ? slice.slice(0, lastSpace) : slice).trim();
}
