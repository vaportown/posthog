/**
 * Browser observability primitives: early-boot error scrubbing and `$exception_list` construction,
 * foreground OOM/tab-crash activity breadcrumbs in `sessionStorage`, and a bounded ring-buffer frame
 * performance tracker. Pure Web APIs only, with no PostHog or Node import.
 */
import { cleanProps, cleanText, cleanUrl, type RoutePattern } from "./attribution.js";
import type { Props } from "./events.js";

// --- Early error scrubbing & PostHog `$exception_list` formatting -----------------------------------------------

/** Maximum early errors buffered before PostHog finishes loading (matches the per-page cap). */
export const EARLY_ERROR_LIMIT = 5;

const EMAIL = /[^\s@<>()"',;:]{1,64}@[^\s@<>()"',;:]{1,255}\.[a-z]{2,}/giu;
const BEARER = /\bBearer\s+[A-Za-z0-9._~+/-]+=*/giu;
const RELATIVE_PATH = /(?<=^|[\s("'])\/[^\s"')]+/gu;

export type ExceptionFrame = Readonly<{
  platform: "web:javascript";
  filename?: string;
  function?: string;
  lineno?: number;
  colno?: number;
  in_app: boolean;
}>;

export type ExceptionMechanism = Readonly<{
  handled: boolean;
  type: string;
  source: string;
  synthetic?: boolean;
}>;

export type ExceptionEntry = Readonly<{
  type: string;
  value: string;
  mechanism: ExceptionMechanism;
  stacktrace?: Readonly<{
    type: "raw";
    frames: readonly ExceptionFrame[];
  }>;
}>;

export type ExceptionPayload = Readonly<Record<string, unknown> & {
  $exception_list: readonly ExceptionEntry[];
  $exception_level: "error";
}>;

/** Scrubs URLs, relative paths, fragments, unlisted query params, emails and bearer tokens from exception text. */
export function scrubExceptionText(text: string, routes: readonly RoutePattern[] = [], maxLength = 500): string {
  const cleaned = cleanText(text, routes)
    .replace(RELATIVE_PATH, (path) => cleanUrl(path, routes))
    .replace(EMAIL, "[email]")
    .replace(BEARER, "Bearer [redacted]")
    .trim();
  return cleaned.length > maxLength ? `${cleaned.slice(0, maxLength - 1)}…` : cleaned;
}

const V8_PARENS = /^\s*at\s+(?:async\s+)?(.+?)\s+\((.+?):(\d+)(?::(\d+))?\)\s*$/u;
const V8_BARE = /^\s*at\s+(?:async\s+)?(.+?):(\d+)(?::(\d+))?\s*$/u;
const GECKO_WEBKIT = /^\s*(.*?)@(.+?):(\d+)(?::(\d+))?\s*$/u;
const URL_SCHEME = /^([a-z][a-z0-9.+-]+):/iu;
const APP_SCHEMES = new Set(["http", "https", "file", "blob", "app", "capacitor", "ionic", "webpack", "webpack-internal"]);

function isAppFilename(filename: string | undefined): boolean {
  if (filename === undefined || filename === "" || filename === "<anonymous>") return false;
  const scheme = URL_SCHEME.exec(filename);
  const name = scheme?.[1]?.toLowerCase();
  return name === undefined || APP_SCHEMES.has(name);
}

function scrubFilename(raw: string, routes: readonly RoutePattern[]): string {
  const trimmed = raw.trim();
  if (/^(?:https?:\/\/|\/)/iu.test(trimmed)) {
    return cleanUrl(trimmed, routes).replace(EMAIL, "[email]");
  }
  if (/^[a-z][a-z0-9.+-]*:\/\//iu.test(trimmed)) {
    const stripped = trimmed.split(/[?#]/u, 1)[0] ?? "";
    return scrubExceptionText(stripped, routes, 240);
  }
  return scrubExceptionText(trimmed, routes, 240);
}

function positiveInt(raw: string | number | undefined): number | undefined {
  const value = typeof raw === "number" ? raw : raw === undefined ? Number.NaN : Number(raw);
  return Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

/**
 * Parses V8/Chrome, Firefox and Safari stack traces into scrubbed PostHog `StackFrame`s, ordered outermost-first
 * (matching PostHog Error Tracking and Sentry).
 */
export function parseStackFrames(stack: string, routes: readonly RoutePattern[] = [], maxFrames = 20): ExceptionFrame[] {
  const frames: ExceptionFrame[] = [];
  for (const line of stack.split("\n")) {
    if (frames.length >= maxFrames) break;
    let fn: string | undefined;
    let file: string | undefined;
    let lineRaw: string | undefined;
    let colRaw: string | undefined;
    const v8Parens = V8_PARENS.exec(line);
    if (v8Parens) {
      fn = v8Parens[1];
      file = v8Parens[2];
      lineRaw = v8Parens[3];
      colRaw = v8Parens[4];
    } else {
      const v8Bare = V8_BARE.exec(line);
      if (v8Bare) {
        file = v8Bare[1];
        lineRaw = v8Bare[2];
        colRaw = v8Bare[3];
      } else {
        const gecko = GECKO_WEBKIT.exec(line);
        if (gecko) {
          fn = gecko[1];
          file = gecko[2];
          lineRaw = gecko[3];
          colRaw = gecko[4];
        }
      }
    }
    if (file === undefined) continue;
    const filename = scrubFilename(file, routes);
    const funcName = fn !== undefined && fn.trim() !== "" && fn.trim() !== "<anonymous>"
      ? scrubExceptionText(fn, routes, 120)
      : "?";
    const lineno = positiveInt(lineRaw);
    const colno = positiveInt(colRaw);
    frames.push({
      platform: "web:javascript",
      ...(filename === "" ? {} : { filename }),
      function: funcName,
      ...(lineno === undefined ? {} : { lineno }),
      ...(colno === undefined ? {} : { colno }),
      in_app: isAppFilename(filename),
    });
  }
  frames.reverse();
  return frames;
}

export type BuildExceptionOptions = Readonly<{
  mechanism: ExceptionMechanism;
  routes?: readonly RoutePattern[];
  currentUrl?: string;
  context?: Props;
  fallbackType?: string;
  fallbackMessage?: string;
  filename?: string;
  lineno?: number;
  colno?: number;
}>;

function extractErrorParts(error: unknown): { type?: string; message?: string; stack?: string } {
  if (error instanceof Error) {
    return {
      ...(error.name !== "" ? { type: error.name } : {}),
      ...(error.message !== "" ? { message: error.message } : {}),
      ...(typeof error.stack === "string" && error.stack !== "" ? { stack: error.stack } : {}),
    };
  }
  if (typeof error === "string") return { message: error };
  if (typeof error === "number" || typeof error === "boolean") return { message: String(error) };
  if (typeof error === "object" && error !== null) {
    const record = error as Record<string, unknown>;
    const type = typeof record.name === "string" && record.name !== "" ? record.name : undefined;
    const message = typeof record.message === "string" && record.message !== "" ? record.message : undefined;
    const stack = typeof record.stack === "string" && record.stack !== "" ? record.stack : undefined;
    return {
      ...(type === undefined ? {} : { type }),
      ...(message === undefined ? {} : { message }),
      ...(stack === undefined ? {} : { stack }),
    };
  }
  return {};
}

/**
 * Builds a scrubbed PostHog `$exception` property bag (`$exception_list` + `$exception_level` + cleaned `$current_url`
 * + sanitized caller context). Never leaks raw emails, query secrets, fragments or private route segments.
 */
export function buildExceptionPayload(error: unknown, options: BuildExceptionOptions): ExceptionPayload {
  const routes = options.routes ?? [];
  const extracted = extractErrorParts(error);
  const rawType = extracted.type ?? options.fallbackType ?? "Error";
  const type = scrubExceptionText(rawType, routes, 80) || "Error";
  const rawValue = extracted.message ?? options.fallbackMessage ?? "Unknown error";
  const value = scrubExceptionText(rawValue, routes, 500) || "Unknown error";

  let frames = extracted.stack === undefined ? [] : parseStackFrames(extracted.stack, routes);
  if (frames.length === 0 && options.filename !== undefined && options.filename !== "") {
    const filename = scrubFilename(options.filename, routes);
    const lineno = positiveInt(options.lineno);
    const colno = positiveInt(options.colno);
    if (filename !== "") {
      frames = [{
        platform: "web:javascript",
        filename,
        function: "?",
        ...(lineno === undefined ? {} : { lineno }),
        ...(colno === undefined ? {} : { colno }),
        in_app: isAppFilename(filename),
      }];
    }
  }

  const entry: ExceptionEntry = {
    type,
    value,
    mechanism: options.mechanism,
    ...(frames.length > 0 ? { stacktrace: { type: "raw", frames } } : {}),
  };

  const safeContext: Record<string, unknown> = {};
  if (options.context !== undefined) {
    for (const [key, item] of Object.entries(options.context)) {
      if (key.startsWith("$") || item === undefined) continue;
      safeContext[key] = item;
    }
  }
  const cleanedContext: Record<string, unknown> = {};
  if (Object.keys(safeContext).length > 0) {
    for (const [key, item] of Object.entries(cleanProps(safeContext, { routes }))) {
      cleanedContext[key] = typeof item === "string"
        ? item.replace(RELATIVE_PATH, (path) => cleanUrl(path, routes)).replace(BEARER, "Bearer [redacted]")
        : item;
    }
  }
  const cleanedUrl = options.currentUrl !== undefined && options.currentUrl !== ""
    ? cleanUrl(options.currentUrl, routes).replace(EMAIL, "[email]")
    : undefined;

  return {
    ...cleanedContext,
    ...(cleanedUrl === undefined ? {} : { $current_url: cleanedUrl }),
    $exception_list: [entry],
    $exception_level: "error",
  };
}

function readAttr(target: Record<string, unknown>, name: string): string | undefined {
  const direct = target[name];
  if (typeof direct === "string" && direct !== "") return direct;
  const getter = target.getAttribute;
  if (typeof getter === "function") {
    try {
      const value = (getter as (attr: string) => unknown).call(target, name);
      if (typeof value === "string" && value !== "") return value;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/**
 * Recognizes capture-phase load errors on first-party `<script>` and `<link rel="stylesheet"|"modulepreload">`
 * elements, returning the tag and scrubbed URL. Third-party and non-code assets return `undefined`.
 */
export function firstPartyResourceError(
  target: unknown,
  pageHref: string,
  hosts: readonly string[],
  routes: readonly RoutePattern[] = [],
): Readonly<{ tag: "script" | "link"; url: string }> | undefined {
  if (typeof target !== "object" || target === null) return undefined;
  const element = target as Record<string, unknown>;
  const rawTag = element.tagName;
  if (typeof rawTag !== "string") return undefined;
  const tagName = rawTag.toUpperCase();

  let tag: "script" | "link";
  let rawUrl: string | undefined;
  if (tagName === "SCRIPT") {
    tag = "script";
    rawUrl = readAttr(element, "src");
  } else if (tagName === "LINK") {
    const rel = (readAttr(element, "rel") ?? "").toLowerCase().split(/\s+/u);
    if (!rel.includes("stylesheet") && !rel.includes("modulepreload")) return undefined;
    tag = "link";
    rawUrl = readAttr(element, "href");
  } else {
    return undefined;
  }
  if (rawUrl === undefined || rawUrl === "") return undefined;

  let resolved: URL;
  let pageUrl: URL;
  try {
    pageUrl = new URL(pageHref);
    resolved = new URL(rawUrl, pageUrl);
  } catch {
    return undefined;
  }
  if (resolved.protocol !== "http:" && resolved.protocol !== "https:") return undefined;
  if (resolved.origin !== pageUrl.origin && !hosts.includes(resolved.hostname)) return undefined;

  return { tag, url: cleanUrl(resolved.href, routes).replace(EMAIL, "[email]") };
}

// --- Foreground OOM / tab-crash breadcrumb (`sessionStorage`) ---------------------------------------------------

export const DEFAULT_ACTIVITY_KEY = "hraness-activity";
const DEFAULT_ACTIVITY_MAX_AGE_MS = 24 * 3_600_000;

export type ActivityMetaValue = string | number | boolean;

export type ActivityRecord = Readonly<{
  activity: string;
  at: number;
  meta?: Readonly<Record<string, ActivityMetaValue>>;
}>;

export type UncleanActivity = Readonly<{
  activity: string;
  at: number;
  ageMs: number;
  meta?: Readonly<Record<string, ActivityMetaValue>>;
}>;

export type ActivityOptions = Readonly<{
  /** Key in `sessionStorage`. Default `hraness-activity`. */
  storageKey?: string;
  /** Optional bounded scalar metadata, scrubbed of emails and URL secrets. */
  meta?: Props;
  /** Route patterns used to scrub URLs in activity labels or metadata. */
  routes?: readonly RoutePattern[];
  /** When false, does nothing and does not touch `sessionStorage`. Default `true`. */
  enabled?: boolean;
  /** Current timestamp in ms (primarily for deterministic tests). Default `Date.now()`. */
  now?: number;
}>;

export type ConsumeActivityOptions = Readonly<{
  /** Key in `sessionStorage`. Default `hraness-activity`. */
  storageKey?: string;
  /** Maximum breadcrumb age in ms before it is treated as stale. Default 24 hours. */
  maxAgeMs?: number;
  /** Current timestamp in ms (primarily for deterministic tests). Default `Date.now()`. */
  now?: number;
  /** When false, returns `undefined` without touching `sessionStorage`. Default `true`. */
  enabled?: boolean;
}>;

function sanitizeActivityMeta(
  meta: Props | undefined,
  routes: readonly RoutePattern[],
): Readonly<Record<string, ActivityMetaValue>> | undefined {
  if (meta === undefined) return undefined;
  const raw: Record<string, unknown> = {};
  let count = 0;
  for (const [key, value] of Object.entries(meta)) {
    if (count >= 12) break;
    if (key.startsWith("$") || key.length === 0 || key.length > 60) continue;
    if (typeof value === "string") {
      raw[key] = value;
      count += 1;
    } else if (typeof value === "number" && Number.isFinite(value)) {
      raw[key] = value;
      count += 1;
    } else if (typeof value === "boolean") {
      raw[key] = value;
      count += 1;
    }
  }
  if (count === 0) return undefined;
  const cleaned = cleanProps(raw, { routes });
  const out: Record<string, ActivityMetaValue> = {};
  for (const [key, value] of Object.entries(cleaned)) {
    if (typeof value === "string") {
      out[key] = value
        .replace(RELATIVE_PATH, (path) => cleanUrl(path, routes))
        .replace(BEARER, "Bearer [redacted]")
        .slice(0, 120);
    } else if ((typeof value === "number" && Number.isFinite(value)) || typeof value === "boolean") {
      out[key] = value;
    }
  }
  return Object.keys(out).length === 0 ? undefined : out;
}

/** Parses a stored activity breadcrumb from `unknown`, rejecting malformed records. */
export function parseActivityRecord(value: unknown): ActivityRecord | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const activity = typeof record.activity === "string" ? record.activity.trim() : "";
  const at = record.at;
  if (activity === "" || activity.length > 80) return undefined;
  if (typeof at !== "number" || !Number.isSafeInteger(at) || at <= 0) return undefined;
  let meta: Record<string, ActivityMetaValue> | undefined;
  if (record.meta !== undefined) {
    if (typeof record.meta !== "object" || record.meta === null || Array.isArray(record.meta)) return undefined;
    const out: Record<string, ActivityMetaValue> = {};
    for (const [key, item] of Object.entries(record.meta as Record<string, unknown>)) {
      if (Object.keys(out).length >= 12) break;
      if (key.length === 0 || key.length > 60) continue;
      if (typeof item === "string") out[key] = item.slice(0, 120);
      else if (typeof item === "number" && Number.isFinite(item)) out[key] = item;
      else if (typeof item === "boolean") out[key] = item;
    }
    if (Object.keys(out).length > 0) meta = out;
  }
  return { activity, at, ...(meta === undefined ? {} : { meta }) };
}

type LifecycleBinding = {
  keys: Set<string>;
  onPageHide: () => void;
  onVisibilityChange: () => void;
};

const activeBindings = new WeakMap<object, LifecycleBinding>();

function removeFromSession(storageKey: string): void {
  try {
    if (typeof sessionStorage !== "undefined") sessionStorage.removeItem(storageKey);
  } catch {
    // Blocked: page still works.
  }
}

function detachLifecycleIfEmpty(win: object, doc: object | undefined, binding: LifecycleBinding): void {
  if (binding.keys.size > 0) return;
  activeBindings.delete(win);
  const w = win as { removeEventListener?: (type: string, listener: () => void) => void };
  w.removeEventListener?.("pagehide", binding.onPageHide);
  const d = doc as { removeEventListener?: (type: string, listener: () => void) => void } | undefined;
  d?.removeEventListener?.("visibilitychange", binding.onVisibilityChange);
}

function registerActivityLifecycle(storageKey: string): void {
  if (typeof window === "undefined") return;
  const winObj: object = window;
  const docObj: object | undefined = typeof document === "undefined" ? undefined : document;
  let binding = activeBindings.get(winObj);
  if (binding === undefined) {
    const clearAll = () => {
      const current = activeBindings.get(winObj);
      if (current === undefined) return;
      for (const key of [...current.keys]) removeFromSession(key);
      current.keys.clear();
      detachLifecycleIfEmpty(winObj, docObj, current);
    };
    binding = {
      keys: new Set<string>(),
      onPageHide: clearAll,
      onVisibilityChange: () => {
        if (typeof document !== "undefined" && document.visibilityState === "hidden") clearAll();
      },
    };
    activeBindings.set(winObj, binding);
    try {
      window.addEventListener("pagehide", binding.onPageHide);
      if (typeof document !== "undefined") document.addEventListener("visibilitychange", binding.onVisibilityChange);
    } catch {
      // Blocked or non-standard host.
    }
  }
  binding.keys.add(storageKey);
}

function unregisterActivityLifecycle(storageKey: string): void {
  if (typeof window === "undefined") return;
  const winObj: object = window;
  const docObj: object | undefined = typeof document === "undefined" ? undefined : document;
  const binding = activeBindings.get(winObj);
  if (binding === undefined) return;
  binding.keys.delete(storageKey);
  detachLifecycleIfEmpty(winObj, docObj, binding);
}

/**
 * Records an active foreground operation in `sessionStorage` so a tab OOM or renderer crash leaves a breadcrumb for
 * the next load. Automatically clears on `pagehide` and `visibilitychange: hidden`. Returns whether a breadcrumb
 * was written.
 */
export function markActivity(activity: string, options: ActivityOptions = {}): boolean {
  if (options.enabled === false) return false;
  if (typeof window === "undefined" || typeof sessionStorage === "undefined") return false;
  if (typeof document !== "undefined" && document.visibilityState === "hidden") return false;
  const routes = options.routes ?? [];
  const label = scrubExceptionText(activity, routes, 80);
  if (label === "") return false;
  const now = options.now ?? Date.now();
  if (!Number.isSafeInteger(now) || now <= 0) return false;
  const meta = sanitizeActivityMeta(options.meta, routes);
  const record: ActivityRecord = { activity: label, at: now, ...(meta === undefined ? {} : { meta }) };
  const storageKey = options.storageKey ?? DEFAULT_ACTIVITY_KEY;
  try {
    sessionStorage.setItem(storageKey, JSON.stringify(record));
  } catch {
    return false;
  }
  registerActivityLifecycle(storageKey);
  return true;
}

/** Clears the active foreground operation breadcrumb from `sessionStorage` and detaches lifecycle listeners if idle. */
export function clearActivity(storageKey: string = DEFAULT_ACTIVITY_KEY): void {
  removeFromSession(storageKey);
  unregisterActivityLifecycle(storageKey);
}

/**
 * Reads and removes any breadcrumb left behind by a previous unclean foreground exit in this tab. Returns
 * `undefined` when no valid recent breadcrumb exists or when `enabled` is false.
 */
export function consumeUncleanActivity(options: ConsumeActivityOptions = {}): UncleanActivity | undefined {
  if (options.enabled === false) return undefined;
  if (typeof sessionStorage === "undefined") return undefined;
  const storageKey = options.storageKey ?? DEFAULT_ACTIVITY_KEY;
  let raw: string | null = null;
  try {
    raw = sessionStorage.getItem(storageKey);
    sessionStorage.removeItem(storageKey);
  } catch {
    return undefined;
  }
  unregisterActivityLifecycle(storageKey);
  if (raw === null || raw === "") return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return undefined;
  }
  const record = parseActivityRecord(parsed);
  if (record === undefined) return undefined;
  const now = options.now ?? Date.now();
  const maxAgeMs = options.maxAgeMs ?? DEFAULT_ACTIVITY_MAX_AGE_MS;
  const ageMs = now - record.at;
  if (!Number.isFinite(maxAgeMs) || maxAgeMs < 0 || !Number.isFinite(ageMs) || ageMs < 0 || ageMs > maxAgeMs) return undefined;
  return {
    activity: record.activity,
    at: record.at,
    ageMs,
    ...(record.meta === undefined ? {} : { meta: record.meta }),
  };
}

// --- Lightweight bounded ring-buffer performance tracker --------------------------------------------------------

export const DEFAULT_PERF_CAPACITY = 300;
export const DEFAULT_LONG_FRAME_MS = 50;
export const DEFAULT_MAX_FRAME_MS = 10_000;

export type PerfSnapshot = Readonly<{
  sample_count: number;
  frame_count: number;
  frame_ms_avg: number;
  frame_ms_p50: number;
  frame_ms_p95: number;
  frame_ms_max: number;
  fps_avg: number;
  long_frames: number;
}>;

export type PerfTrackerOptions = Readonly<{
  /** Ring buffer size in frame deltas. Clamped to 1..300; default 300. */
  capacity?: number;
  /** Frame duration threshold in ms counted as a long/jank frame. Default 50. */
  longFrameMs?: number;
  /** Upper bound in ms above which a single delta is ignored as a sleep/pause gap. Default 10000. */
  maxFrameMs?: number;
  /** Minimum buffered samples required for `flush()` to emit a snapshot. Default 1. */
  minSamples?: number;
  /** Pause automatically when `document.visibilityState` becomes `"hidden"`. Default `true`. */
  autoPauseOnHidden?: boolean;
  /** Clock function returning monotonic milliseconds. Default `performance.now()`. */
  now?: () => number;
  /** Optional callback invoked on `flush()` with the summary snapshot (errors caught). */
  onFlush?: (snapshot: PerfSnapshot) => void;
}>;

export type PerfTracker = Readonly<{
  /** Records one rendered frame timestamp (ms). Zero heap allocations on the hot path. */
  frame(timestamp?: number): void;
  /** Breaks the frame delta chain so idle/paused gaps are never measured as a slow frame. */
  pause(): void;
  /** Clears buffered samples and counters without detaching listeners. */
  reset(): void;
  /** Summarizes buffered samples, invokes `onFlush` if provided, resets the buffer, and returns the snapshot. */
  flush(): PerfSnapshot | undefined;
  /** Stops tracking, clears internal state, and removes any `visibilitychange` listener. */
  dispose(): void;
}>;

const clampWhole = (value: number | undefined, fallback: number, min: number, max: number): number =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.floor(value))) : fallback;

const round2 = (value: number): number => Math.round(value * 100) / 100;

function defaultClock(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now();
}

/**
 * Creates a lightweight frame-time tracker backed by a fixed 300-sample `Float64Array` ring buffer.
 * Call `frame()` inside `requestAnimationFrame`, `pause()` on idle/visibility hide, `flush()` to summarize and reset,
 * and `dispose()` on unmount.
 */
export function createPerfTracker(options: PerfTrackerOptions = {}): PerfTracker {
  const capacity = clampWhole(options.capacity, DEFAULT_PERF_CAPACITY, 1, DEFAULT_PERF_CAPACITY);
  const longFrameMs = typeof options.longFrameMs === "number" && Number.isFinite(options.longFrameMs) && options.longFrameMs > 0
    ? options.longFrameMs
    : DEFAULT_LONG_FRAME_MS;
  const maxFrameMs = typeof options.maxFrameMs === "number" && Number.isFinite(options.maxFrameMs) && options.maxFrameMs > 0
    ? options.maxFrameMs
    : DEFAULT_MAX_FRAME_MS;
  const minSamples = clampWhole(options.minSamples, 1, 1, capacity);
  const clock = options.now ?? defaultClock;

  const samples = new Float64Array(capacity);
  let writeIndex = 0;
  let count = 0;
  let totalFrames = 0;
  let lastTimestamp: number | undefined;
  let disposed = false;

  const pause = () => {
    lastTimestamp = undefined;
  };

  const reset = () => {
    writeIndex = 0;
    count = 0;
    totalFrames = 0;
    lastTimestamp = undefined;
  };

  const autoPause = options.autoPauseOnHidden !== false && typeof document !== "undefined";
  const boundDoc = autoPause ? document : undefined;
  const onVisibilityChange = () => {
    if (boundDoc !== undefined && boundDoc.visibilityState === "hidden") pause();
  };
  if (boundDoc !== undefined) {
    try {
      boundDoc.addEventListener("visibilitychange", onVisibilityChange);
    } catch {
      // Non-standard host.
    }
  }

  return {
    frame(timestamp?: number) {
      if (disposed) return;
      const ts = timestamp ?? clock();
      if (!Number.isFinite(ts)) return;
      if (lastTimestamp === undefined) {
        lastTimestamp = ts;
        return;
      }
      const dt = ts - lastTimestamp;
      lastTimestamp = ts;
      if (!Number.isFinite(dt) || dt <= 0 || dt > maxFrameMs) return;
      samples[writeIndex] = dt;
      writeIndex = (writeIndex + 1) % capacity;
      if (count < capacity) count += 1;
      totalFrames += 1;
    },
    pause,
    reset,
    flush(): PerfSnapshot | undefined {
      if (disposed) return undefined;
      if (count < minSamples) {
        reset();
        return undefined;
      }
      const sorted = new Float64Array(count);
      let sum = 0;
      let longFrames = 0;
      for (let index = 0; index < count; index += 1) {
        const dt = samples[index] ?? 0;
        sorted[index] = dt;
        sum += dt;
        if (dt > longFrameMs) longFrames += 1;
      }
      sorted.sort();
      const avg = sum / count;
      const p50 = sorted[Math.max(0, Math.min(count - 1, Math.ceil(count * 0.5) - 1))] ?? 0;
      const p95 = sorted[Math.max(0, Math.min(count - 1, Math.ceil(count * 0.95) - 1))] ?? 0;
      const max = sorted[count - 1] ?? 0;
      const rawFps = avg > 0 ? 1000 / avg : 0;
      const snapshot: PerfSnapshot = {
        sample_count: count,
        frame_count: totalFrames,
        frame_ms_avg: round2(avg),
        frame_ms_p50: round2(p50),
        frame_ms_p95: round2(p95),
        frame_ms_max: round2(max),
        fps_avg: Number.isFinite(rawFps) ? round2(rawFps) : 0,
        long_frames: longFrames,
      };
      reset();
      if (options.onFlush !== undefined) {
        try {
          options.onFlush(snapshot);
        } catch {
          // Telemetry never breaks the render loop.
        }
      }
      return snapshot;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      reset();
      if (boundDoc !== undefined) {
        const removable = boundDoc as unknown as { removeEventListener?: (type: string, listener: () => void) => void };
        removable.removeEventListener?.("visibilitychange", onVisibilityChange);
      }
    },
  };
}
