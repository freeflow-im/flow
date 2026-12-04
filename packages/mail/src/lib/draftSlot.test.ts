import { describe, expect, it, vi } from 'vitest';
import type { OutgoingMessage } from '../api';
import { DraftSlot, onDraftsChanged, type DraftApi } from './draftSlot';

const payload = (subject: string) => ({ message: { to: [], subject, html: `<p>${subject}</p>` }, files: [] });

function fakeApi() {
  let uid = 10;
  const saves: OutgoingMessage[] = [];
  const deletes: number[] = [];
  const gates: (() => void)[] = [];
  let hold = false;
  const api: DraftApi = {
    async saveDraft(_account, message) {
      saves.push(message);
      if (hold) await new Promise<void>((r) => gates.push(r));
      return { folder: 'Drafts', uid: ++uid };
    },
    async deleteDraft(_account, _folder, u) {
      deletes.push(u);
      return {};
    },
  };
  return { api, saves, deletes, hold: (on: boolean) => void (hold = on), release: () => gates.splice(0).forEach((g) => g()) };
}

describe('DraftSlot', () => {
  it('each save replaces the copy before it, so one draft is left', async () => {
    const f = fakeApi();
    const slot = new DraftSlot('acc', null, f.api, async () => null);
    await slot.save(payload('One'));
    expect(slot.ref).toEqual({ folder: 'Drafts', uid: 11 });
    expect(f.saves[0]!.replacesDraft).toBeUndefined();
    await slot.save(payload('Two'));
    expect(f.saves[1]!.replacesDraft).toEqual({ folder: 'Drafts', uid: 11 });
    expect(slot.ref).toEqual({ folder: 'Drafts', uid: 12 });
    expect(slot.status).toBe('saved');
  });

  it('saves one at a time, folding the ones asked for meanwhile into the latest', async () => {
    const f = fakeApi();
    const slot = new DraftSlot('acc', null, f.api, async () => null);
    f.hold(true);
    const first = slot.save(payload('A'));
    await vi.waitFor(() => expect(f.saves).toHaveLength(1));
    void slot.save(payload('B'));
    void slot.save(payload('C'));
    expect(slot.busy).toBe(true);
    f.hold(false);
    f.release();
    await first;
    expect(f.saves.map((m) => m.subject)).toEqual(['A', 'C']);
    expect(f.saves[1]!.replacesDraft).toEqual({ folder: 'Drafts', uid: 11 });
    expect(await slot.settled()).toEqual({ folder: 'Drafts', uid: 12 });
  });

  it('a draft opened to edit is replaced by the first save, and Delete message deletes the newest copy', async () => {
    const f = fakeApi();
    const slot = new DraftSlot('acc', { folder: 'Drafts', uid: 5 }, f.api, async () => null);
    expect(slot.existing).toBe(true);
    await slot.save(payload('Edited'));
    expect(f.saves[0]!.replacesDraft).toEqual({ folder: 'Drafts', uid: 5 });
    await slot.discard();
    expect(f.deletes).toEqual([11]);
    expect(slot.ref).toBeNull();
  });

  it('reads a picture from an attachment URL once: later saves still have it after its copy is gone', async () => {
    const f = fakeApi();
    const read = vi.fn(async () => new Blob(['png'], { type: 'image/png' }));
    const slot = new DraftSlot('acc', { folder: 'Drafts', uid: 5 }, f.api, read);
    const html = '<p>Hi <img src="/v1/mail/accounts/acc/messages/5/attachments/1?folder=Drafts&inline=1"></p>';
    await slot.save({ message: { to: [], subject: 's', html }, files: [] });
    await slot.save({ message: { to: [], subject: 's2', html }, files: [] });
    expect(read).toHaveBeenCalledTimes(1);
    expect(f.saves.every((m) => m.attachments?.length === 1 && m.html.includes('cid:'))).toBe(true);
  });

  it('a failed save says so and keeps the copy it had; the app hears of every change', async () => {
    const heard: string[] = [];
    const off = onDraftsChanged((a, folder) => heard.push(`${a}/${folder}`));
    const slot = new DraftSlot('acc', null, { saveDraft: async () => Promise.reject(new Error('offline')), deleteDraft: async () => ({}) }, async () => null);
    await slot.save(payload('x'));
    expect(slot.status).toBe('error');
    expect(slot.ref).toBeNull();
    const ok = new DraftSlot('acc', null, fakeApi().api, async () => null);
    await ok.save(payload('y'));
    expect(heard).toEqual(['acc/Drafts']);
    off();
  });
});
