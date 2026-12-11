// Virtual backgrounds (task #89): blur, a built-in picture, or a picture of your own behind you on camera. The effect
// itself is RealtimeKit's background package (lib/backgroundEffect.ts, loaded only when an effect is turned on); this
// file is the choice: what can be chosen, what this browser remembers, and whether the browser can do it at all.

export type Background =
  | { kind: 'none' }
  | { kind: 'blur'; strength: 'light' | 'strong' }
  | { kind: 'image'; id: string };

export const NO_BACKGROUND: Background = { kind: 'none' };

/** The blur strength (0–100) the package is given for each choice. */
export const BLUR_STRENGTH = { light: 25, strong: 60 } as const;

/** The id of the picture the person uploaded (one per browser; a new upload replaces it). */
export const OWN_IMAGE = 'own';

/** Built-in pictures, drawn in the browser (lib/backgroundEffect.ts drawPreset): two-stop gradients with a soft light. */
export interface Preset {
  id: string;
  label: string;
  from: string;
  to: string;
}

export const PRESETS: readonly Preset[] = [
  { id: 'dusk', label: 'Dusk', from: '#2b1055', to: '#d16ba5' },
  { id: 'ocean', label: 'Ocean', from: '#0f2027', to: '#2c88a8' },
  { id: 'forest', label: 'Forest', from: '#0b3d2e', to: '#7fb77e' },
  { id: 'sand', label: 'Sand', from: '#c9a27e', to: '#f3e7d3' },
  { id: 'slate', label: 'Slate', from: '#232526', to: '#6b7a8f' },
];

const CHOICE_KEY = 'flow.meet.background';
const IMAGE_KEY = 'flow.meet.backgroundImage';

export function sameBackground(a: Background, b: Background): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'blur' && b.kind === 'blur') return a.strength === b.strength;
  if (a.kind === 'image' && b.kind === 'image') return a.id === b.id;
  return true;
}

/** Reads a stored choice; anything unknown (an old preset, an own picture that is gone) is no background. */
export function parseBackground(raw: unknown, hasOwnImage: boolean): Background {
  if (!raw || typeof raw !== 'object') return NO_BACKGROUND;
  const r = raw as Record<string, unknown>;
  if (r.kind === 'blur' && (r.strength === 'light' || r.strength === 'strong')) return { kind: 'blur', strength: r.strength };
  if (r.kind === 'image' && typeof r.id === 'string') {
    if (r.id === OWN_IMAGE ? hasOwnImage : PRESETS.some((p) => p.id === r.id)) return { kind: 'image', id: r.id };
  }
  return NO_BACKGROUND;
}

export function rememberedBackground(): Background {
  try {
    return parseBackground(JSON.parse(localStorage.getItem(CHOICE_KEY) ?? 'null'), !!ownImage());
  } catch {
    return NO_BACKGROUND;
  }
}

export function rememberBackground(b: Background): void {
  try {
    localStorage.setItem(CHOICE_KEY, JSON.stringify(b));
  } catch {
    // Not kept: no background next time.
  }
}

/** The uploaded picture as a data URL, or null. */
export function ownImage(): string | null {
  try {
    const v = localStorage.getItem(IMAGE_KEY);
    return v && v.startsWith('data:image/') ? v : null;
  } catch {
    return null;
  }
}

/** Keeps the uploaded picture; false when the browser would not store it (too large, or storage off). */
export function rememberOwnImage(dataUrl: string): boolean {
  try {
    localStorage.setItem(IMAGE_KEY, dataUrl);
    return true;
  } catch {
    return false;
  }
}

/**
 * Whether this browser can run the effect, by the package's own rule (its `isSupported`), without loading the package:
 * it needs WebGL, and it does not run on iOS or on Safari before 17. `webgl` is whether a canvas gives a WebGL context.
 */
export function backgroundsSupported(userAgent: string, webgl: boolean, touchMac = false): boolean {
  if (!webgl) return false;
  if (/iPhone|iPad|iPod/.test(userAgent) || touchMac) return false;
  const safari = /Version\/(\d+)[\d.]*.*Safari\//.exec(userAgent);
  const otherEngine = /Chrome\/|Chromium\/|CriOS\/|FxiOS\/|Edg\//.test(userAgent);
  if (safari && !otherEngine && Number(safari[1]) < 17) return false;
  return true;
}

let supported: boolean | undefined;

/** backgroundsSupported for this browser (worked out once). */
export function canUseBackgrounds(): boolean {
  if (supported !== undefined) return supported;
  try {
    const canvas = document.createElement('canvas');
    const webgl = !!(canvas.getContext('webgl2') || canvas.getContext('webgl'));
    // iPadOS asks for desktop pages and says "Macintosh"; it is told apart by its touch screen.
    const touchMac = /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
    supported = backgroundsSupported(navigator.userAgent, webgl, touchMac);
  } catch {
    supported = false;
  }
  return supported;
}
