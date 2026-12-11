// Runs the chosen background (lib/background.ts) with RealtimeKit's background package. The package (and its TFLite
// model, fetched from Cloudflare's asset host) loads only when someone first turns an effect on, so Meet costs nothing
// more for everyone else.
//
// The package reads only three things from the meeting it is given: `self.rawVideoTrack`, `self.videoEnabled` (its
// drawing loop stops when this turns false) and `self.setVideoMiddlewareGlobalConfig`. So the check screen's preview
// gives it a small stand-in for `self` around the preview's own camera track, and the room gives it the real `self`.
import type { RTKSelf } from '@cloudflare/realtimekit';
import { BLUR_STRENGTH, ownImage, OWN_IMAGE, PRESETS, type Background, type Preset } from './background';

type Package = typeof import('@cloudflare/realtimekit-virtual-background');
type Transformer = Awaited<ReturnType<Package['default']['init']>>;
type Middleware = Awaited<ReturnType<Transformer['createBackgroundBlurVideoMiddleware']>>;
/** RealtimeKit's middleware type (the package's is the same function, typed more narrowly). */
type RtkMiddleware = Parameters<RTKSelf['addVideoMiddleware']>[0];

interface SelfLike {
  readonly rawVideoTrack: MediaStreamTrack | undefined;
  readonly videoEnabled: boolean;
  setVideoMiddlewareGlobalConfig(config: { disablePerFrameCanvasRendering: boolean }): Promise<void>;
}

let pkg: Promise<Package> | null = null;

function loadPackage(): Promise<Package> {
  pkg ??= import('@cloudflare/realtimekit-virtual-background').catch((e: unknown) => {
    pkg = null;
    throw e;
  });
  return pkg;
}

async function makeTransformer(self: () => SelfLike): Promise<Transformer> {
  const { default: VB } = await loadPackage();
  return VB.init({ meeting: { get self() { return self(); } } as never });
}

const presetUrls = new Map<string, string>();

/** A built-in picture as a JPEG data URL: the preset's gradient corner to corner, with a soft light top right. */
export function drawPreset(p: Preset): string {
  const cached = presetUrls.get(p.id);
  if (cached) return cached;
  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 720;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 720, 1280, 0);
  g.addColorStop(0, p.from);
  g.addColorStop(1, p.to);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 1280, 720);
  const light = ctx.createRadialGradient(1050, 120, 0, 1050, 120, 700);
  light.addColorStop(0, 'rgba(255,255,255,0.22)');
  light.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, 1280, 720);
  const url = canvas.toDataURL('image/jpeg', 0.9);
  presetUrls.set(p.id, url);
  return url;
}

function imageUrl(id: string): string {
  if (id === OWN_IMAGE) {
    const own = ownImage();
    if (!own) throw new Error('Your picture is no longer saved in this browser. Upload it again.');
    return own;
  }
  const preset = PRESETS.find((p) => p.id === id);
  if (!preset) throw new Error('That background is not available.');
  return drawPreset(preset);
}

function middlewareFor(t: Transformer, b: Exclude<Background, { kind: 'none' }>): Promise<Middleware> {
  return b.kind === 'blur' ? t.createBackgroundBlurVideoMiddleware(BLUR_STRENGTH[b.strength]) : t.createStaticBackgroundVideoMiddleware(imageUrl(b.id));
}

/**
 * The background of a person's camera in a room. `set` replaces the effect (one at a time, in order); it stays on when
 * the camera is turned off and on, or switched. `stop` when leaving.
 */
export function roomBackground(self: RTKSelf): { set(b: Background): Promise<void>; stop(): void } {
  let transformer: Promise<Transformer> | null = null;
  let current: RtkMiddleware | null = null;
  let chain: Promise<void> = Promise.resolve();
  const check = (r: { success: boolean; message: string }) => {
    if (!r.success) throw new Error(r.message || 'the camera did not accept it');
  };
  return {
    set(b) {
      const run = chain.then(async () => {
        if (current) {
          const old = current;
          current = null;
          check(await self.removeVideoMiddleware(old));
        }
        if (b.kind === 'none') return;
        transformer ??= makeTransformer(() => self).catch((e: unknown) => {
          transformer = null;
          throw e;
        });
        const m = (await middlewareFor(await transformer, b)) as unknown as RtkMiddleware;
        check(await self.addVideoMiddleware(m));
        current = m;
      });
      chain = run.catch(() => {});
      return run;
    },
    stop() {
      void transformer?.then((t) => t.destruct()).catch(() => {});
    },
  };
}

// The check screen's preview: one transformer for the page, reading whichever preview is running.
let previewSelf: SelfLike = { rawVideoTrack: undefined, videoEnabled: false, setVideoMiddlewareGlobalConfig: async () => {} };
let previewTransformer: Promise<Transformer> | null = null;

const windowTimers = {
  setTimeout: (cb: () => void, ms?: number) => window.setTimeout(cb, ms),
  clearTimeout: (id: number) => window.clearTimeout(id),
};

/**
 * Draws the camera `track` with background `b` onto `canvas`, until the returned stop is called. `onError` hears a
 * failure (the package not loading, the camera giving no size).
 */
export function startPreview(track: MediaStreamTrack, b: Exclude<Background, { kind: 'none' }>, canvas: HTMLCanvasElement, onError: (e: unknown) => void): () => void {
  const mine: SelfLike = { rawVideoTrack: track, videoEnabled: true, setVideoMiddlewareGlobalConfig: async () => {} };
  let stopped = false;
  void (async () => {
    previewTransformer ??= makeTransformer(() => previewSelf).catch((e: unknown) => {
      previewTransformer = null;
      throw e;
    });
    const t = await previewTransformer;
    if (stopped) return;
    // Ends any earlier preview's drawing loop before this one starts.
    t.destruct();
    previewSelf = mine;
    const m = await middlewareFor(t, b);
    if (stopped) return;
    await (m as unknown as RtkMiddleware & ((h: { canvas: HTMLCanvasElement; WorkerTimers: typeof windowTimers }) => Promise<void>))({ canvas, WorkerTimers: windowTimers });
  })().catch((e: unknown) => !stopped && onError(e));
  return () => {
    stopped = true;
    (mine as { videoEnabled: boolean }).videoEnabled = false;
    if (previewSelf === mine) void previewTransformer?.then((t) => t.destruct()).catch(() => {});
  };
}

/** Turns an uploaded picture into a 1280×720 JPEG data URL (cropped to fill, like the background it becomes). */
export async function prepareOwnImage(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Choose a picture file (JPEG, PNG, WebP…).');
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 720;
  const scale = Math.max(1280 / bitmap.width, 720 / bitmap.height);
  const w = bitmap.width * scale;
  const h = bitmap.height * scale;
  canvas.getContext('2d')!.drawImage(bitmap, (1280 - w) / 2, (720 - h) / 2, w, h);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.85);
}
