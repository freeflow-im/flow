// How this person sees their own camera tile in a meeting (components/Room.tsx). In the grid like everyone else, shrunk
// to a small picture-in-picture floating in a corner of the stage, or hidden. It is a layout choice on this screen only:
// the camera keeps sending, so everyone else still sees the full video. Remembered per browser for the next meeting.

export type SelfViewMode = 'full' | 'small' | 'hidden';
export type Corner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
export type SelfView = { mode: SelfViewMode; corner: Corner };

export const DEFAULT_SELF_VIEW: SelfView = { mode: 'full', corner: 'bottom-right' };

const KEY = 'flow.meet.selfView';
const MODES: readonly SelfViewMode[] = ['full', 'small', 'hidden'];
const CORNERS: readonly Corner[] = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];

export function rememberedSelfView(): SelfView {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown> | null;
    const mode = MODES.find((m) => m === raw?.mode) ?? DEFAULT_SELF_VIEW.mode;
    const corner = CORNERS.find((c) => c === raw?.corner) ?? DEFAULT_SELF_VIEW.corner;
    return { mode, corner };
  } catch {
    return DEFAULT_SELF_VIEW;
  }
}

export function rememberSelfView(view: SelfView): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(view));
  } catch {
    // Not kept: the next meeting starts with the self view in the grid.
  }
}

/** The corner of a width × height box nearest to the point (x, y), measured from the box's top-left. */
export function nearestCorner(x: number, y: number, width: number, height: number): Corner {
  return `${y < height / 2 ? 'top' : 'bottom'}-${x < width / 2 ? 'left' : 'right'}`;
}

/**
 * Whether the self view leaves the stage to float (or hide). Only when there is something else to look at: someone
 * else in the room or a shared screen. Alone in the room, the self view stays on the stage whatever was chosen.
 */
export function selfFloats(mode: SelfViewMode, people: readonly string[], self: string, presenter: string | null): boolean {
  return mode !== 'full' && (people.some((id) => id !== self) || (!!presenter && people.includes(presenter)));
}
