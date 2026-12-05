// Where a message being written is kept in the account's Drafts folder while it is written. The server keeps no "draft id":
// a save appends the message to Drafts and deletes the copy it replaces (`replacesDraft`, docs/specs/mail-api.md Drafts), so
// each save gives a new UID. The slot holds the latest one and runs saves one at a time, so every save replaces the one
// before it and only the newest copy is left. One slot goes with a message for as long as it is being written: from the
// card under a conversation to the dialog, and back into a composer after a failed send (`ComposeRequest.drafts`).
import { mailApi, type OutgoingMessage } from '../api';
import type { Outgoing } from './compose';
import { fetchOurs, outgoingMessage } from './outgoing';

export interface SavedDraft {
  folder: string;
  uid: number;
}
export type DraftStatus = 'idle' | 'saving' | 'saved' | 'error';
type Payload = Pick<Outgoing, 'message' | 'files'>;

export interface DraftApi {
  saveDraft(accountId: string, message: OutgoingMessage): Promise<{ folder: string; uid: number | null }>;
  deleteDraft(accountId: string, folder: string, uid: number): Promise<unknown>;
}

/** Told whenever an account's Drafts changed here (App.tsx refreshes the lists). */
const listeners = new Set<(accountId: string, folder: string) => void>();
export function onDraftsChanged(fn: (accountId: string, folder: string) => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}
const changed = (accountId: string, folder: string) => listeners.forEach((fn) => fn(accountId, folder));

export class DraftSlot {
  /** The copy in Drafts now (a draft opened to edit starts as that draft). */
  ref: SavedDraft | null;
  status: DraftStatus = 'idle';
  /** Whether this slot was opened on a draft that was already saved (Edit draft), not one it made. */
  readonly existing: boolean;
  private next: Payload | null = null;
  private deleting = false;
  private running: Promise<void> | null = null;
  private subscribers = new Set<() => void>();
  /** Pictures the body shows from this app's attachment URLs (a quote's, an opened draft's), read once: a save deletes the
   *  copy they were read from. */
  private pictures = new Map<string, Promise<Blob | null>>();

  constructor(
    readonly accountId: string,
    ref: SavedDraft | null = null,
    private api: DraftApi = mailApi,
    private read: (url: string) => Promise<Blob | null> = fetchOurs,
  ) {
    this.ref = ref;
    this.existing = !!ref;
  }

  subscribe = (fn: () => void) => {
    this.subscribers.add(fn);
    return () => void this.subscribers.delete(fn);
  };
  getStatus = () => this.status;
  private set(status: DraftStatus) {
    this.status = status;
    this.subscribers.forEach((fn) => fn());
  }

  /** Whether a save or a delete is waiting or under way. */
  get busy(): boolean {
    return this.running !== null;
  }

  /** Saves `payload` as the draft, after any save under way; saves asked for meanwhile are folded into the latest. */
  save(payload: Payload): Promise<void> {
    this.next = payload;
    return this.run();
  }

  /** Deletes the draft (after any save under way): Delete message. Nothing is saved after it. */
  discard(): Promise<void> {
    this.next = null;
    this.deleting = true;
    return this.run();
  }

  /** Once every save asked for is done: the copy in Drafts then (what Send replaces). */
  async settled(): Promise<SavedDraft | null> {
    while (this.running) await this.running;
    return this.ref;
  }

  private run(): Promise<void> {
    if (!this.running)
      this.running = this.loop().finally(() => {
        this.running = null;
      });
    return this.running;
  }

  private async loop(): Promise<void> {
    for (;;) {
      if (this.deleting) {
        this.deleting = false;
        this.next = null;
        const ref = this.ref;
        this.ref = null;
        if (ref) {
          await this.api.deleteDraft(this.accountId, ref.folder, ref.uid).catch((e: unknown) => console.warn(`[mail] delete draft: ${String(e)}`));
          changed(this.accountId, ref.folder);
        }
        this.set('idle');
        return;
      }
      const payload = this.next;
      if (!payload) return;
      this.next = null;
      this.set('saving');
      try {
        const message = await outgoingMessage(payload, (url) => this.picture(url));
        const replaces = this.ref;
        const saved = await this.api.saveDraft(this.accountId, { ...message, ...(replaces ? { replacesDraft: replaces } : {}) });
        // A server that cannot say where it put it (no UIDPLUS, no Message-ID found): the next save makes a new copy.
        this.ref = saved.uid !== null ? { folder: saved.folder, uid: saved.uid } : null;
        if (!this.deleting) this.set(this.next ? 'saving' : 'saved');
        changed(this.accountId, saved.folder);
      } catch (e) {
        console.warn(`[mail] save draft: ${e instanceof Error ? e.message : String(e)}`);
        this.set('error');
      }
    }
  }

  private picture(url: string): Promise<Blob | null> {
    let p = this.pictures.get(url);
    if (!p) {
      p = this.read(url);
      this.pictures.set(url, p);
    }
    return p;
  }
}
