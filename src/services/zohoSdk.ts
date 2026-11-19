/**
 * READ-ONLY wrapper around the Zoho CRM Widget JS SDK (window.ZOHO).
 *
 * Only read calls are exposed: META.getLayouts, API.coql, API.searchRecord,
 * API.getAllRecords, API.getRelatedRecords, CONFIG.getOrgInfo, CONNECTION.invoke (GET only),
 * FUNCTIONS.execute (read-only Deluge function get_lead_emails)
 * and UI.Record.open
 * (navigation, new tab).
 * There are deliberately no insert / update / delete helpers in this app.
 *
 * The SDK only works when the app runs as a widget inside Zoho CRM.
 */


const SDK_URL = 'https://live.zwidgets.com/js-sdk/1.2/ZohoEmbededAppSDK.min.js';
const INIT_TIMEOUT_MS = 15_000;

interface ZohoSdk {
  embeddedApp: { on: (event: string, handler: (data: any) => void) => void; init: () => Promise<void> };
  CRM: {
    API: Record<string, (config?: any) => Promise<any>>;
    META: Record<string, (config?: any) => Promise<any>>;
    CONFIG: Record<string, (config?: any) => Promise<any>>;
    CONNECTION: { invoke: (name: string, request: any) => Promise<any> };
    FUNCTIONS: { execute: (name: string, request: any) => Promise<any> };
    UI: { Record: Record<string, (config: any) => Promise<any>>; Resize: (size: { height?: number | string; width?: number | string }) => Promise<any> };
  };
}

declare global {
  interface Window {
    ZOHO?: ZohoSdk;
  }
}

export type ZohoRecord = Record<string, any>;

export interface Page<T> {
  data: T[];
  more: boolean;
  /** Untouched SDK response, for logging. */
  raw: unknown;
}

/* ------------------------------------------------------------------ */
/* Init                                                                */
/* ------------------------------------------------------------------ */

/** True when the page is framed (as a Zoho CRM widget is). */
export const isInsideZoho = (): boolean => window.parent !== window;

let initPromise: Promise<void> | null = null;

export function initZoho(): Promise<void> {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    await loadScript(SDK_URL);
    const ZOHO = window.ZOHO;
    if (!ZOHO) throw new Error('Zoho SDK loaded but window.ZOHO is missing');
    const pageLoad = new Promise<void>((resolve) => ZOHO.embeddedApp.on('PageLoad', () => resolve()));
    await withTimeout(ZOHO.embeddedApp.init(), INIT_TIMEOUT_MS, 'Zoho embeddedApp.init');
    await withTimeout(pageLoad, INIT_TIMEOUT_MS, 'Zoho widget PageLoad');
  })().catch((err) => {
    initPromise = null; // allow retry
    throw toError(err, 'Could not connect to Zoho CRM');
  });
  return initPromise;
}

const sdk = (): ZohoSdk => {
  if (!window.ZOHO?.CRM) throw new Error('Zoho SDK not initialised');
  return window.ZOHO;
};

/** Run an SDK call; SDK calls sometimes resolve with an error body instead of rejecting. */
async function call<T = any>(fn: () => Promise<T>, label: string): Promise<T> {
  let res: any;
  try {
    res = await fn();
  } catch (err) {
    throw Object.assign(toError(err, `${label} failed`), { zoho: err });
  }
  if (res?.status === 'error' || (Array.isArray(res?.data) && res.data.length === 1 && res.data[0]?.status === 'error')) {
    throw Object.assign(toError(res, `${label} failed`), { zoho: res });
  }
  return res as T;
}

/**
 * Records are under `data`, except the Emails related list, which Zoho
 * returns under `email_related_list` (older API versions: `emails`).
 */
const toPage = <T,>(res: any): Page<T> => {
  const list = [res?.data, res?.email_related_list, res?.emails].find(Array.isArray) ?? [];
  return { data: list, more: Boolean(res?.info?.more_records), raw: res };
};

/* ------------------------------------------------------------------ */
/* Read calls                                                          */
/* ------------------------------------------------------------------ */

export const getLayouts = async (module: string): Promise<any[]> =>
  (await call(() => sdk().CRM.META.getLayouts({ Entity: module }), `getLayouts(${module})`))?.layouts ?? [];

export const coql = async <T = ZohoRecord,>(selectQuery: string): Promise<Page<T>> =>
  toPage<T>(await call(() => sdk().CRM.API.coql({ select_query: selectQuery }), 'COQL'));

export const searchByCriteria = async <T = ZohoRecord,>(module: string, criteria: string, page: number, perPage = 200): Promise<Page<T>> =>
  toPage<T>(
    await call(
      () => sdk().CRM.API.searchRecord({ Entity: module, Type: 'criteria', Query: criteria, page, per_page: perPage, delay: false }),
      `search(${module})`,
    ),
  );

export const getAllRecords = async <T = ZohoRecord,>(module: string, page: number, sortBy?: string, perPage = 200): Promise<Page<T>> =>
  toPage<T>(
    await call(
      () => sdk().CRM.API.getAllRecords({ Entity: module, page, per_page: perPage, sort_order: 'desc', ...(sortBy ? { sort_by: sortBy } : {}) }),
      `getAllRecords(${module})`,
    ),
  );

export const getRelatedRecords = async <T = ZohoRecord,>(module: string, id: string, relatedList: string, page = 1, perPage = 200): Promise<Page<T>> =>
  toPage<T>(
    await call(
      () => sdk().CRM.API.getRelatedRecords({ Entity: module, RecordID: id, RelatedList: relatedList, page, per_page: perPage }),
      `getRelatedRecords(${module}/${relatedList})`,
    ),
  );

/**
 * Run a (read-only) Deluge standalone function and return its output,
 * parsed from JSON when possible. Arguments go in as { arguments: JSON }.
 */
export async function executeFunction(name: string, args: Record<string, unknown>): Promise<any> {
  let res: any;
  try {
    res = await call(() => sdk().CRM.FUNCTIONS.execute(name, { arguments: JSON.stringify(args) }), `function ${name}`);
  } catch (err) {
    // Zoho's error body (code / details) explains *why* — log it in full.
    console.error(`[Zoho] function ${name} error body`, JSON.stringify((err as { zoho?: unknown })?.zoho ?? err, null, 2));
    throw err;
  }
  if (res?.code && String(res.code).toLowerCase() !== 'success') {
    throw new Error(res?.message || res?.details?.message || `function ${name} failed (${res.code})`);
  }
  const out = res?.details?.output ?? res?.details?.userMessage?.[0] ?? res?.details ?? res;
  if (typeof out !== 'string') return out;
  if (!out.trim()) throw new Error(`function ${name} returned an empty output — end the Deluge function with: return result.toString();`);
  try {
    return JSON.parse(out);
  } catch {
    return { raw: out };
  }
}

/* ------------------------------------------------------------------ */
/* REST API through a CRM connection (GET only)                        */
/* ------------------------------------------------------------------ */

/** API domain matching the CRM data centre the widget runs in (crm.zoho.in → www.zohoapis.in). */
export function apiDomain(): string {
  const origin = crmOrigin();
  const tld = origin?.match(/zoho\.([a-z.]+)$/i)?.[1];
  return `https://www.zohoapis.${tld ?? 'com'}`;
}

/**
 * GET a Zoho REST endpoint through a connection, e.g.
 *   restGet('zohocrm', '/crm/v8/Leads/123/Emails', { page: 1, per_page: 200 })
 * — the JS equivalent of zoho.crm.v8.getRelatedRecords(..., "zohocrm").
 * Only GET is exposed: this app never writes.
 */
export async function restGet(connection: string, path: string, params: Record<string, string | number> = {}): Promise<any> {
  const res = await call(
    () =>
      sdk().CRM.CONNECTION.invoke(connection, {
        url: `${apiDomain()}${path}`,
        method: 'GET',
        param_type: 1,
        parameters: params,
        headers: {},
      }),
    `connection(${connection}) GET ${path}`,
  );
  // The API body is in details.statusMessage — an object, a JSON string, or '' (204 no content).
  const body = res?.details?.statusMessage ?? res?.details ?? res;
  if (typeof body === 'string') {
    if (!body.trim()) return {};
    try {
      return JSON.parse(body);
    } catch {
      return { raw: body };
    }
  }
  if (body?.status === 'error' || body?.code === 'INVALID_TOKEN' || body?.code === 'OAUTH_SCOPE_MISMATCH') {
    throw toError(body, `GET ${path} failed`);
  }
  return body;
}

/* ------------------------------------------------------------------ */
/* Opening records in a new browser tab                                */
/* ------------------------------------------------------------------ */

/** e.g. "https://crm.zoho.com/crm/org123456" — filled after init from org info. */
let crmBaseUrl: string | null = null;

/** Origin of the Zoho CRM page hosting the widget (handles .com / .in / .eu …). */
function crmOrigin(): string | null {
  const fromAncestors = (window.location as Location & { ancestorOrigins?: DOMStringList }).ancestorOrigins?.[0];
  const candidate = fromAncestors || document.referrer;
  try {
    const origin = new URL(candidate).origin;
    return /\.zoho\.|zohocrm/i.test(origin) ? origin : null;
  } catch {
    return null;
  }
}

/** Read org info (read-only) so record links can be built for new-tab opening. */
export async function prepareRecordLinks(): Promise<void> {
  if (crmBaseUrl) return;
  try {
    const res = await call(() => sdk().CRM.CONFIG.getOrgInfo(), 'getOrgInfo');
    const org = res?.org?.[0];
    const origin = crmOrigin() ?? 'https://crm.zoho.com';
    if (org?.domain_name) crmBaseUrl = `${origin}/crm/${org.domain_name}`;
  } catch (err) {
    console.warn('[Zoho] org info unavailable; record links will use the SDK', err);
  }
}

/**
 * Open a record in Zoho CRM in a NEW browser tab (navigation only).
 * Uses a direct link when known (synchronous, so pop-up blockers allow it),
 * otherwise asks the SDK to open it with Target "_blank".
 */
export function openRecordInNewTab(module: string, id: string): void {
  if (crmBaseUrl) {
    window.open(`${crmBaseUrl}/tab/${module}/${id}`, '_blank', 'noopener');
    return;
  }
  void call(() => sdk().CRM.UI.Record.open({ Entity: module, RecordID: id, Target: '_blank' }), 'openRecord').catch((e) =>
    console.warn('[Zoho] open record failed', e),
  );
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const scripts = new Map<string, Promise<void>>();

function loadScript(src: string): Promise<void> {
  const existing = scripts.get(src);
  if (existing) return existing;
  const p = new Promise<void>((resolve, reject) => {
    const el = document.createElement('script');
    el.src = src;
    el.async = true;
    el.onload = () => resolve();
    el.onerror = () => {
      scripts.delete(src);
      el.remove();
      reject(new Error(`Failed to load ${src}`));
    };
    document.head.appendChild(el);
  });
  scripts.set(src, p);
  return p;
}

export function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${label} timed out after ${ms / 1000}s`)), ms);
    promise.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

export function toError(err: unknown, fallback: string): Error {
  if (err instanceof Error) return err;
  if (err && typeof err === 'object') {
    const e = err as Record<string, any>;
    const first = Array.isArray(e.data) ? e.data[0] : e;
    return new Error(first?.message || e.message || fallback);
  }
  return new Error(typeof err === 'string' ? err : fallback);
}

/** Run async jobs with at most `limit` in flight. */
export async function pool<T, R>(items: T[], limit: number, job: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await job(items[i]);
    }
  });
  await Promise.all(workers);
  return out;
}
