import { afterEach, describe, expect, test } from "bun:test";

import {
  buildExceptionPayload,
  clearActivity,
  consumeUncleanActivity,
  createPerfTracker,
  DEFAULT_ACTIVITY_KEY,
  firstPartyResourceError,
  markActivity,
  parseActivityRecord,
  parseStackFrames,
  scrubExceptionText,
} from "./browser-observability.js";

const saved = new Map<string, PropertyDescriptor | undefined>();
function setGlobal(name: string, value: unknown) {
  if (!saved.has(name)) saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}
afterEach(() => {
  for (const [name, descriptor] of saved) {
    if (descriptor === undefined) Reflect.deleteProperty(globalThis, name);
    else Object.defineProperty(globalThis, name, descriptor);
  }
  saved.clear();
});

function fakeBrowserEnv(initialSession: Record<string, string> = {}) {
  const sessionMap = new Map<string, string>(Object.entries(initialSession));
  const winListeners = new Map<string, Set<() => void>>();
  const docListeners = new Map<string, Set<() => void>>();
  let visibilityState: "visible" | "hidden" = "visible";

  const win = {
    addEventListener(type: string, listener: () => void) {
      const set = winListeners.get(type) ?? new Set();
      set.add(listener);
      winListeners.set(type, set);
    },
    removeEventListener(type: string, listener: () => void) {
      winListeners.get(type)?.delete(listener);
    },
  };
  const doc = {
    get visibilityState() { return visibilityState; },
    set visibilityState(next: "visible" | "hidden") { visibilityState = next; },
    addEventListener(type: string, listener: () => void) {
      const set = docListeners.get(type) ?? new Set();
      set.add(listener);
      docListeners.set(type, set);
    },
    removeEventListener(type: string, listener: () => void) {
      docListeners.get(type)?.delete(listener);
    },
  };
  const sessionStorage = {
    getItem: (key: string) => sessionMap.get(key) ?? null,
    setItem: (key: string, value: string) => { sessionMap.set(key, value); },
    removeItem: (key: string) => { sessionMap.delete(key); },
  };
  setGlobal("window", win);
  setGlobal("document", doc);
  setGlobal("sessionStorage", sessionStorage);
  return {
    sessionMap,
    winListeners,
    docListeners,
    firePageHide() {
      for (const listener of [...(winListeners.get("pagehide") ?? [])]) listener();
    },
    setVisibility(next: "visible" | "hidden") {
      visibilityState = next;
      for (const listener of [...(docListeners.get("visibilitychange") ?? [])]) listener();
    },
  };
}

describe("exception scrubbing and formatting", () => {
  test("scrubs emails, bearer tokens, data/blob URIs, fragments, query secrets, relative paths and private routes", () => {
    const raw = "Failed for user@example.com with Bearer secret_token_123 at https://example.com/library/item-99?token=xyz&utm_source=hn#frag, /assets/lazy.css?k=secret#top, (/library/secret-doc?token=abc#frag) and data:image/png;base64,AAAA";
    const scrubbed = scrubExceptionText(raw, ["/library/*"]);
    expect(scrubbed).not.toContain("user@example.com");
    expect(scrubbed).not.toContain("secret_token_123");
    expect(scrubbed).not.toContain("item-99");
    expect(scrubbed).not.toContain("secret-doc");
    expect(scrubbed).not.toContain("token=xyz");
    expect(scrubbed).not.toContain("token=abc");
    expect(scrubbed).not.toContain("k=secret");
    expect(scrubbed).not.toContain("#frag");
    expect(scrubbed).not.toContain("#top");
    expect(scrubbed).not.toContain("AAAA");
    expect(scrubbed).toContain("[email]");
    expect(scrubbed).toContain("Bearer [redacted]");
    expect(scrubbed).toContain("https://example.com/library/*?utm_source=hn");
    expect(scrubbed).toContain("/assets/lazy.css");
    expect(scrubbed).toContain("(/library/*)");
  });

  test("parses V8, Firefox and Safari stacks, scrubs frame filenames including non-http schemes, and reverses to outermost-first", () => {
    const v8 = [
      "TypeError: Cannot read properties of undefined",
      "    at render (https://example.com/library/secret-1/chunk.js?sig=abc#h:42:17)",
      "    at bundle (webpack-internal:///./src/app.ts?token=secret#frag:8:2)",
      "    at async https://example.com/assets/app.js?v=1:10:5",
    ].join("\n");
    const frames = parseStackFrames(v8, ["/library/*"]);
    expect(frames).toEqual([
      { platform: "web:javascript", filename: "https://example.com/assets/app.js", function: "?", lineno: 10, colno: 5, in_app: true },
      { platform: "web:javascript", filename: "webpack-internal:///./src/app.ts", function: "bundle", lineno: 8, colno: 2, in_app: true },
      { platform: "web:javascript", filename: "https://example.com/library/*", function: "render", lineno: 42, colno: 17, in_app: true },
    ]);

    const safari = "hydrate@https://example.com:8443/assets/main.js?secret=1:99:4\n@https://example.com/entry.js:1";
    const safariFrames = parseStackFrames(safari);
    expect(safariFrames).toEqual([
      { platform: "web:javascript", filename: "https://example.com/entry.js", function: "?", lineno: 1, in_app: true },
      { platform: "web:javascript", filename: "https://example.com:8443/assets/main.js", function: "hydrate", lineno: 99, colno: 4, in_app: true },
    ]);
  });

  test("builds structured PostHog $exception_list payload, scrubs bearer tokens and relative paths in context, and protects $-prefixed keys", () => {
    const err = new TypeError("boom for alice@example.com at https://example.com/s/secret?k=1#hash");
    err.stack = "TypeError: boom\n    at boot (https://example.com/assets/app.js?secret=1:12:3)";
    const payload = buildExceptionPayload(err, {
      mechanism: { handled: true, type: "captureError", source: "early_boot" },
      routes: ["/s/:slug"],
      currentUrl: "https://example.com/s/secret?token=abc#frag",
      context: {
        boundary: "editor",
        note: "contact alice@example.com with Bearer secret_ctx_tok at /s/secret?k=1",
        $exception_list: "should-be-dropped",
        $current_url: "https://evil.invalid/",
      },
    });
    expect(payload.$exception_level).toBe("error");
    expect(payload.$current_url).toBe("https://example.com/s/:slug");
    expect(payload.boundary).toBe("editor");
    expect(payload.note).toBe("contact [email] with Bearer [redacted] at /s/:slug");
    expect(payload.$exception_list).toHaveLength(1);
    const entry = payload.$exception_list[0];
    expect(entry?.type).toBe("TypeError");
    expect(entry?.value).toBe("boom for [email] at https://example.com/s/:slug");
    expect(entry?.mechanism).toEqual({ handled: true, type: "captureError", source: "early_boot" });
    expect(entry?.stacktrace).toEqual({
      type: "raw",
      frames: [{ platform: "web:javascript", filename: "https://example.com/assets/app.js", function: "boot", lineno: 12, colno: 3, in_app: true }],
    });
    expect(JSON.stringify(payload)).not.toContain("alice@example.com");
    expect(JSON.stringify(payload)).not.toContain("secret_ctx_tok");
    expect(JSON.stringify(payload)).not.toContain("secret");
    expect(JSON.stringify(payload)).not.toContain("evil.invalid");
  });

  test("handles arbitrary non-Error thrown values safely without dumping objects", () => {
    const fromNull = buildExceptionPayload(null, {
      mechanism: { handled: true, type: "captureError", source: "runtime" },
      fallbackMessage: "Fallback text",
    });
    expect(fromNull.$exception_list[0]).toMatchObject({ type: "Error", value: "Fallback text" });

    const fromObj = buildExceptionPayload({ email: "secret@example.com", token: "abc" }, {
      mechanism: { handled: false, type: "onunhandledrejection", source: "early_boot" },
      fallbackType: "UnhandledRejection",
      fallbackMessage: "Unhandled promise rejection",
    });
    expect(fromObj.$exception_list[0]).toMatchObject({ type: "UnhandledRejection", value: "Unhandled promise rejection" });
    expect(JSON.stringify(fromObj)).not.toContain("secret@example.com");
  });

  test("recognizes first-party script and stylesheet/modulepreload link load errors only", () => {
    const hosts = ["example.com", "cdn.example.com"];
    const routes = ["/library/*"];
    expect(firstPartyResourceError({ tagName: "SCRIPT", src: "/assets/chunk.js?secret=1#h" }, "https://example.com/app", hosts, routes))
      .toEqual({ tag: "script", url: "https://example.com/assets/chunk.js" });
    expect(firstPartyResourceError({ tagName: "LINK", rel: "stylesheet", href: "https://cdn.example.com/library/item-1/style.css?k=1" }, "https://example.com/app", hosts, routes))
      .toEqual({ tag: "link", url: "https://cdn.example.com/library/*" });
    expect(firstPartyResourceError({ tagName: "LINK", rel: "modulepreload", href: "/assets/mod.js" }, "https://example.com/app", hosts, routes))
      .toEqual({ tag: "link", url: "https://example.com/assets/mod.js" });
    // Ignored: third-party scripts, icon links, images, inline scripts.
    expect(firstPartyResourceError({ tagName: "SCRIPT", src: "https://third-party.invalid/ad.js" }, "https://example.com/", hosts, routes)).toBeUndefined();
    expect(firstPartyResourceError({ tagName: "LINK", rel: "icon", href: "/favicon.ico" }, "https://example.com/", hosts, routes)).toBeUndefined();
    expect(firstPartyResourceError({ tagName: "IMG", src: "/photo.png" }, "https://example.com/", hosts, routes)).toBeUndefined();
    expect(firstPartyResourceError({ tagName: "SCRIPT", src: "" }, "https://example.com/", hosts, routes)).toBeUndefined();
  });
});

describe("foreground OOM / tab-crash activity breadcrumbs", () => {
  test("marks, scrubs long strings before truncating, consumes once and rejects stale, invalid maxAgeMs or malformed records", () => {
    const env = fakeBrowserEnv();
    const longPrefix = "a".repeat(110);
    expect(markActivity("export_video", {
      meta: {
        codec: "h264",
        owner: `${longPrefix} alice@example.com`,
        auth: "Bearer secret_meta_tok",
        url: "https://example.com/s/secret?token=1",
        rel: "/s/secret?k=1",
        frames: 120,
        hdr: true,
      },
      routes: ["/s/:slug"],
      now: 1_700_000_000_000,
    })).toBe(true);
    const raw = env.sessionMap.get(DEFAULT_ACTIVITY_KEY);
    expect(raw).toBeDefined();
    expect(raw).not.toContain("alice@example.com");
    expect(raw).not.toContain("alice@");
    expect(raw).not.toContain("secret_meta_tok");
    expect(raw).not.toContain("token=1");
    expect(raw).not.toContain("k=1");
    expect(raw).not.toContain("secret");

    // Simulate reload after unclean exit: consume reads and removes atomically.
    const crash = consumeUncleanActivity({ now: 1_700_000_005_000 });
    expect(crash).toEqual({
      activity: "export_video",
      at: 1_700_000_000_000,
      ageMs: 5_000,
      meta: {
        codec: "h264",
        owner: `${longPrefix} [email]`,
        auth: "Bearer [redacted]",
        url: "https://example.com/s/:slug",
        rel: "/s/:slug",
        frames: 120,
        hdr: true,
      },
    });
    expect(env.sessionMap.has(DEFAULT_ACTIVITY_KEY)).toBe(false);
    expect(consumeUncleanActivity({ now: 1_700_000_006_000 })).toBeUndefined();

    // Stale, invalid maxAgeMs or malformed records are removed and ignored.
    env.sessionMap.set(DEFAULT_ACTIVITY_KEY, JSON.stringify({ activity: "old", at: 1_700_000_000_000 }));
    expect(consumeUncleanActivity({ now: 1_700_000_000_000 + 25 * 3_600_000 })).toBeUndefined();
    expect(env.sessionMap.has(DEFAULT_ACTIVITY_KEY)).toBe(false);

    env.sessionMap.set(DEFAULT_ACTIVITY_KEY, JSON.stringify({ activity: "nan_age", at: 1_700_000_000_000 }));
    expect(consumeUncleanActivity({ now: 1_700_000_001_000, maxAgeMs: Number.NaN })).toBeUndefined();
    expect(env.sessionMap.has(DEFAULT_ACTIVITY_KEY)).toBe(false);

    env.sessionMap.set(DEFAULT_ACTIVITY_KEY, JSON.stringify({ activity: "neg_age", at: 1_700_000_000_000 }));
    expect(consumeUncleanActivity({ now: 1_700_000_001_000, maxAgeMs: -1 })).toBeUndefined();
    expect(env.sessionMap.has(DEFAULT_ACTIVITY_KEY)).toBe(false);

    env.sessionMap.set(DEFAULT_ACTIVITY_KEY, "{not-json");
    expect(consumeUncleanActivity()).toBeUndefined();
    expect(env.sessionMap.has(DEFAULT_ACTIVITY_KEY)).toBe(false);
  });

  test("auto-clears on pagehide and visibilitychange: hidden, and detaches listeners on clearActivity", () => {
    const env = fakeBrowserEnv();
    expect(markActivity("render_pass", { now: 1000 })).toBe(true);
    expect(env.winListeners.get("pagehide")?.size).toBe(1);
    expect(env.docListeners.get("visibilitychange")?.size).toBe(1);
    env.firePageHide();
    expect(env.sessionMap.has(DEFAULT_ACTIVITY_KEY)).toBe(false);
    expect(env.winListeners.get("pagehide")?.size).toBe(0);
    expect(env.docListeners.get("visibilitychange")?.size).toBe(0);

    expect(markActivity("render_pass", { now: 2000 })).toBe(true);
    env.setVisibility("visible");
    expect(env.sessionMap.has(DEFAULT_ACTIVITY_KEY)).toBe(true);
    env.setVisibility("hidden");
    expect(env.sessionMap.has(DEFAULT_ACTIVITY_KEY)).toBe(false);
    expect(env.docListeners.get("visibilitychange")?.size).toBe(0);

    // Marking while hidden is ignored.
    expect(markActivity("render_pass", { now: 3000 })).toBe(false);
    expect(env.sessionMap.has(DEFAULT_ACTIVITY_KEY)).toBe(false);

    env.setVisibility("visible");
    expect(markActivity("render_pass", { now: 4000 })).toBe(true);
    clearActivity();
    expect(env.sessionMap.has(DEFAULT_ACTIVITY_KEY)).toBe(false);
    expect(env.winListeners.get("pagehide")?.size).toBe(0);
  });

  test("disabled mode does not touch sessionStorage at all", () => {
    const env = fakeBrowserEnv({ [DEFAULT_ACTIVITY_KEY]: JSON.stringify({ activity: "existing", at: 1000 }) });
    expect(markActivity("new_work", { enabled: false, now: 2000 })).toBe(false);
    expect(consumeUncleanActivity({ enabled: false, now: 2000 })).toBeUndefined();
    expect(env.sessionMap.get(DEFAULT_ACTIVITY_KEY)).toContain("existing");
  });

  test("parseActivityRecord rejects malformed inputs", () => {
    for (const bad of [null, 42, [], {}, { activity: "", at: 1 }, { activity: "ok", at: -1 }, { activity: "ok", at: 1.5 }, { activity: "x".repeat(81), at: 1 }, { activity: "ok", at: 1, meta: [] }]) {
      expect(parseActivityRecord(bad)).toBeUndefined();
    }
  });
});

describe("createPerfTracker", () => {
  test("bounded 300-sample ring buffer computes avg, p50, p95, max, fps and long frames", () => {
    const flushed: unknown[] = [];
    const tracker = createPerfTracker({
      autoPauseOnHidden: false,
      longFrameMs: 50,
      onFlush: (snapshot) => { flushed.push(snapshot); },
    });
    expect(tracker.flush()).toBeUndefined();

    // Feed 500 deltas: first 200 are slow (100ms), last 300 are smooth (16ms).
    let ts = 1000;
    tracker.frame(ts);
    for (let i = 0; i < 200; i += 1) {
      ts += 100;
      tracker.frame(ts);
    }
    for (let i = 0; i < 290; i += 1) {
      ts += 16;
      tracker.frame(ts);
    }
    for (let i = 0; i < 10; i += 1) {
      ts += 60;
      tracker.frame(ts);
    }

    const snap = tracker.flush();
    expect(snap).toBeDefined();
    expect(snap?.sample_count).toBe(300);
    expect(snap?.frame_count).toBe(500);
    expect(snap?.frame_ms_p50).toBe(16);
    expect(snap?.frame_ms_p95).toBe(16);
    expect(snap?.frame_ms_max).toBe(60);
    expect(snap?.long_frames).toBe(10);
    expect(snap?.frame_ms_avg).toBeCloseTo((290 * 16 + 10 * 60) / 300, 1);
    expect(snap?.fps_avg).toBeGreaterThan(50);
    expect(flushed).toEqual([snap]);

    // Buffer was reset after flush.
    expect(tracker.flush()).toBeUndefined();
    tracker.dispose();
  });

  test("pause, visibilitychange auto-pause, reset, throwing onFlush and dispose", () => {
    const env = fakeBrowserEnv();
    const tracker = createPerfTracker({
      onFlush: () => { throw new Error("callback boom"); },
    });
    expect(env.docListeners.get("visibilitychange")?.size).toBe(1);

    tracker.frame(100);
    tracker.frame(116); // +16ms
    tracker.pause();
    tracker.frame(5000); // baseline re-established after pause
    tracker.frame(5020); // +20ms

    // Visibility hide auto-pauses.
    env.setVisibility("hidden");
    tracker.frame(9000); // baseline re-established
    tracker.frame(9024); // +24ms

    const snap = tracker.flush();
    expect(snap).toEqual({
      sample_count: 3,
      frame_count: 3,
      frame_ms_avg: 20,
      frame_ms_p50: 20,
      frame_ms_p95: 24,
      frame_ms_max: 24,
      fps_avg: 50,
      long_frames: 0,
    });

    // reset clears without detaching listener.
    tracker.frame(10_000);
    tracker.frame(10_016);
    tracker.reset();
    expect(tracker.flush()).toBeUndefined();
    expect(env.docListeners.get("visibilitychange")?.size).toBe(1);

    // dispose detaches listener and makes future calls no-ops.
    tracker.dispose();
    expect(env.docListeners.get("visibilitychange")?.size).toBe(0);
    tracker.frame(20_000);
    tracker.frame(20_016);
    expect(tracker.flush()).toBeUndefined();

    // Subnormal tiny frame delta guards fps_avg against Infinity.
    const tiny = createPerfTracker({ autoPauseOnHidden: false });
    tiny.frame(0);
    tiny.frame(1e-320);
    const tinySnap = tiny.flush();
    expect(tinySnap).toBeDefined();
    expect(tinySnap?.fps_avg).toBe(0);
    expect(Number.isFinite(tinySnap?.fps_avg ?? Number.NaN)).toBe(true);
    tiny.dispose();
  });
});
