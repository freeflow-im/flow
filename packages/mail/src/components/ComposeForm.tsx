// The composer itself, shared by the dialog (Compose.tsx: New message, a draft, and every mode on narrow screens) and the
// card under a message in a conversation (InlineCompose.tsx: Reply, Reply all and Forward on wide screens). To, Cc and Bcc
// as chips (the card shows them as one line, "Ann Lee (ann@x.com)", until clicked), the subject (the dialog only), the
// rich-text body (Editor.tsx), files picked, dropped or chosen from Docs (DocsPicker.tsx). Reply, Reply all and Forward arrive prefilled (lib/compose.ts), as
// does a saved draft opened to edit (sending it removes it from Drafts). Send checks what it can at once, then hands the
// message over (`onSend`, an `Outgoing`) and the composer closes: App.tsx sends it while a toast says "Sending…", and offers
// to open it again if that fails. What is written is saved to Drafts as it is written (lib/draftSlot.ts: a moment after the
// last change, each save replacing the one before), and Send replaces the saved copy. Closing with something written asks
// whether to leave it in Drafts or delete it; a composer that goes away otherwise (another one opened) leaves it in Drafts.
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode, type Ref } from 'react';
import { ChevronDown, FileText, Forward, Link2, Loader2, Paperclip, Reply, ReplyAll, Send, Trash2, Upload, X } from 'lucide-react';
import { hasFlowRef, readFlowRef, whenDragEnds } from '@flow/suite-bar';
import { attachmentUrl, mailApi, MAX_SEND_BYTES, type Address, type MailAccount } from '../api';
import { parseAddressList } from '../lib/addresses';
import { DraftSlot } from '../lib/draftSlot';
import { isDraftEmpty, tightParagraphs, type AnswerMode, type ComposeDraft, type ComposeMode, type ComposeRequest, type Outgoing } from '../lib/compose';
import { fileSize } from '../lib/format';
import { attachedAs, docsFiles, type DocsFile } from '../lib/docsFiles';
import { docsFileOfRef, fetchMembers, linkByDefault, linksBlock, memberOf, shareWith, useOrgMembers } from '../lib/docsLink';
import { useActiveOrganizationId } from '../hooks/organization';
import { DocsPicker } from './DocsPicker';
import { cn } from '../lib/utils';
import { EditorArea, EditorToolbar, useMailEditor } from './Editor';
import { QuoteToggle } from './QuoteToggle';
import { quoteText, splitQuote } from '../lib/quote';
import { AddressField } from './AddressField';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './ui/dropdown-menu';

interface FileItem {
  id: number;
  name: string;
  type: string;
  size: number;
  file: Blob | null;
  status: 'loading' | 'ready' | 'error';
  forwarded: boolean;
  /** Dropped from Docs (the side panel): sent as a link or attached, by the recipients unless the person chose (`pick`). */
  docs?: DocsFile;
  pick?: 'link' | 'attachment';
}

export const TITLES: Record<ComposeMode, string> = { new: 'New message', reply: 'Reply', replyAll: 'Reply all', forward: 'Forward', draft: 'Draft' };
const MODE_ICONS: Record<AnswerMode, typeof Reply> = { reply: Reply, replyAll: ReplyAll, forward: Forward };

let nextFileId = 1;
const trimTrailing = (html: string) => html.replace(/(<p><\/p>)+$/, '');
/** A reply's quote, kept out of the editor behind "⋯" until asked for, as Gmail does; a forward shows what it forwards. */
const fold = (mode: ComposeMode, html: string) => (mode === 'forward' ? null : splitQuote(html));

/** What the shells ask of the composer: Escape and the close button ask before dropping what was written. */
export interface ComposerHandle {
  requestClose(): void;
  /** Nothing written worth asking about. */
  isEmpty(): boolean;
  /** The composer as it is now, to open again elsewhere (the inline card moved to the dialog). */
  snapshot(): ComposeRequest;
  focus(): void;
  /** Adds Docs files dropped on the conversation it answers (a link or an attachment, as a drop on it would). */
  addDocs(list: DocsFile[]): void;
}

export interface ComposeFormProps {
  account: MailAccount;
  request: ComposeRequest;
  /** The dialog's layout (title, From, the fields, the subject) or the inline card's (the mode menu, the recipients as one line). */
  variant: 'dialog' | 'inline';
  handle?: Ref<ComposerHandle | null> | undefined;
  onClose(): void;
  /** Send was pressed and the message is fine to send: the composer is done; the caller sends it. */
  onSend(out: Outgoing): void;
  /** The dialog's title row, given the title, the close button and the subject. */
  header?: ((title: string, close: () => void, subject: string) => ReactNode) | undefined;
  /** Only the title row shows (the dialog minimized); everything written stays. */
  collapsed?: boolean | undefined;
}

/** How long after the last change the message is saved to Drafts. */
export const AUTOSAVE_MS = 1500;
const SAVE_STATUS = { idle: '', saving: 'Saving…', saved: 'Saved to Drafts', error: 'Could not save to Drafts' } as const;

/** "Ann Lee (ann@x.com)", or the bare address. */
const recipientText = (a: Address) => (a.name && a.name !== a.address ? `${a.name} (${a.address})` : a.address);

export function ComposeForm({ account, request, variant, handle, onClose, onSend, header, collapsed }: ComposeFormProps) {
  const inline = variant === 'inline';
  const [mode, setMode] = useState<ComposeMode>(request.mode);
  // The message the current mode started as: what "nothing written" is measured against, and its threading headers.
  const [initial, setInitial] = useState<ComposeDraft>(request.draft);
  const [to, setTo] = useState<Address[]>(request.draft.to);
  // The account's contacts, for the address fields' completion.
  const suggest = useCallback((q: string) => mailApi.contacts(account.id, q), [account.id]);
  const [cc, setCc] = useState<Address[]>(request.draft.cc);
  const [bcc, setBcc] = useState<Address[]>(request.draft.bcc);
  const [showCc, setShowCc] = useState(request.draft.cc.length > 0 || request.draft.bcc.length > 0);
  // The inline card shows the recipients as one line until clicked; a forward (nobody yet) starts with the fields open.
  const [fieldsOpen, setFieldsOpen] = useState(!inline || request.draft.to.length + request.draft.cc.length + request.draft.bcc.length === 0);
  const [subject, setSubject] = useState(request.draft.subject);
  const [files, setFiles] = useState<FileItem[]>(() => (request.files ?? []).map((f) => ({ id: nextFileId++, ...f, status: 'ready' as const })));
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  // The copy in Drafts: carried over when the message opens again, else a draft opened to edit, else none yet.
  const [slot] = useState(() => request.drafts ?? new DraftSlot(account.id, request.mode === 'draft' ? request.source ?? null : null));
  const saveStatus = useSyncExternalStore(slot.subscribe, slot.getStatus);
  const [dragging, setDragging] = useState(false);
  const [picking, setPicking] = useState(false);
  const [sharing, setSharing] = useState(false);
  useEffect(() => (dragging ? whenDragEnds(() => setDragging(false)) : undefined), [dragging]);
  // The organization's members: who a dropped Docs file can go to as a link (lib/docsLink.ts), and is shared with.
  const workspace = useActiveOrganizationId();
  const members = useOrgMembers(workspace);
  const pending = useRef({ to: '', cc: '', bcc: '' });
  const fileInput = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  // The quote of a reply (or a draft) stays out of the editor, and goes back on the end of what is sent, until "⋯" puts it in.
  const [start] = useState(() => fold(request.mode, request.draft.html));
  const [hiddenQuote, setHiddenQuote] = useState<string | null>(start?.quote ?? null);
  // A forward's To comes first; anything else starts in the body, above the quote.
  const editor = useMailEditor(start?.head ?? request.draft.html, request.draft.to.length > 0);
  const baseline = useRef<string | null>(null);
  useEffect(() => {
    // StrictMode and TipTap may hand over an editor that is already destroyed; the next one sets it.
    if (editor && !editor.isDestroyed && baseline.current === null) baseline.current = editor.getHTML();
  }, [editor]);
  const live = editor && !editor.isDestroyed ? editor : null;

  // A forward (or a draft) carries the original's attachments: fetched here, sent again as the person's own.
  const loadForwarded = useCallback(
    (list: NonNullable<ComposeDraft['forwardAttachments']>) => {
      const src = request.source;
      if (!list.length || !src) return;
      const items = list.map((a) => ({ id: nextFileId++, name: a.filename, type: a.mimeType, size: a.size, file: null, status: 'loading' as const, forwarded: true }));
      setFiles((f) => [...f, ...items]);
      for (const [i, a] of list.entries()) {
        const item = items[i]!;
        fetch(attachmentUrl(account.id, src.folder, src.uid, a.index), { credentials: 'same-origin' })
          .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
          .then(
            (blob) => setFiles((f) => f.map((x) => (x.id === item.id ? { ...x, file: blob, size: blob.size, status: 'ready' } : x))),
            () => setFiles((f) => f.map((x) => (x.id === item.id ? { ...x, status: 'error' } : x))),
          );
      }
    },
    [request.source, account.id],
  );
  const loaded = useRef(false);
  useEffect(() => {
    // Once (StrictMode runs effects twice); a composer opened again already has its files.
    if (loaded.current || request.files) return;
    loaded.current = true;
    if (request.draft.forwardAttachments) loadForwarded(request.draft.forwardAttachments);
    if (request.docs?.length) addFromDocs(request.docs, true);
    // addFromDocs is this render's; it only adds.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request, loadForwarded]);

  // A dropped Docs file is a link when every recipient is a colleague who can open it (lib/docsLink.ts), unless chosen.
  const addressesOf = (r: { to: Address[]; cc: Address[]; bcc: Address[] }) => [...r.to, ...r.cc, ...r.bcc].map((a) => a.address);
  const autoLink = linkByDefault(account.email, addressesOf({ to, cc, bcc }), members ?? []);
  const asLink = (f: FileItem) => !!f.docs && (f.pick ? f.pick === 'link' : autoLink);
  const total = files.reduce((n, f) => (asLink(f) ? n : n + f.size), 0);
  const addFiles = (list: FileList | File[]) => {
    const added = Array.from(list).map((file) => ({ id: nextFileId++, name: file.name, type: file.type || 'application/octet-stream', size: file.size, file, status: 'ready' as const, forwarded: false }));
    setFiles((f) => [...f, ...added]);
  };

  /**
   * Files chosen in Docs: shown at once, attached when their bytes arrive (a document is made into a file first).
   * `dropped`: dragged from the side panel, so a link or an attachment by the recipients (the bytes are read either way).
   */
  const addFromDocs = (list: DocsFile[], dropped = false) => {
    const items = list.map((d) => ({ id: nextFileId++, ...attachedAs(d), size: d.kind === 'file' ? (d.size ?? 0) : 0, file: null, status: 'loading' as const, forwarded: false, ...(dropped ? { docs: d } : {}) }));
    setFiles((f) => [...f, ...items]);
    for (const [i, d] of list.entries()) {
      const item = items[i]!;
      docsFiles.fetch(d).then(
        ({ blob, name, type }) => setFiles((f) => f.map((x) => (x.id === item.id ? { ...x, name, type, file: blob, size: blob.size, status: 'ready' } : x))),
        () => setFiles((f) => f.map((x) => (x.id === item.id ? { ...x, status: 'error' } : x))),
      );
    }
  };

  // The editor adds an empty paragraph after a closing quote on its first change (TipTap's trailing node): not a change.
  const bodyChanged = () => baseline.current !== null && !!live && trimTrailing(live.getHTML()) !== trimTrailing(baseline.current);
  /** The whole body: the editor's, with the folded quote after it. */
  const fullHtml = () => (live ? live.getHTML() + (hiddenQuote ?? '') : request.draft.html);
  /** "⋯" clicked: the quote goes into the editor, under what was written, where it can be trimmed or quoted in. */
  const showQuote = () => {
    if (!live || !hiddenQuote) return;
    const written = bodyChanged();
    const { from, to } = live.state.selection;
    live.commands.insertContentAt(live.state.doc.content.size, hiddenQuote);
    live.commands.setTextSelection({ from, to });
    if (!written) baseline.current = live.getHTML();
    setHiddenQuote(null);
  };
  const empty = () =>
    !request.restored &&
    isDraftEmpty(
      {
        to,
        cc,
        bcc,
        subject,
        text: (live?.getText() ?? '') + pending.current.to + pending.current.cc + pending.current.bcc,
        bodyChanged: bodyChanged(),
        attachments: files.filter((f) => !f.forwarded).length,
      },
      // A new message measured from nothing, unless it opened with recipients (the person card's Send mail): those are not something written.
      mode === 'new' && initial.to.length + initial.cc.length + initial.bcc.length === 0 ? null : initial,
    );

  /** The recipients with what was typed but not yet a chip; `strict` throws on what is not an address. */
  const recipients = (strict: boolean) => {
    const finish = (list: Address[], text: string, label: string) => {
      if (!text.trim()) return list;
      const { addresses, invalid } = parseAddressList(text);
      if (invalid.length && strict) throw new Error(`${label}: “${invalid.join(', ')}” is not an email address.`);
      return [...list, ...addresses];
    };
    return { to: finish(to, pending.current.to, 'To'), cc: finish(cc, pending.current.cc, 'Cc'), bcc: finish(bcc, pending.current.bcc, 'Bcc') };
  };
  const snapshot = (r = recipients(false)): ComposeRequest => ({
    ...request,
    mode,
    draft: { ...initial, ...r, subject, html: fullHtml(), forwardAttachments: undefined },
    files: files.filter((f) => !f.docs && f.status === 'ready' && f.file).map((f) => ({ name: f.name, type: f.type, size: f.size, file: f.file!, forwarded: f.forwarded })),
    docs: files.flatMap((f) => (f.docs ? [f.docs] : [])),
    restored: true,
    drafts: slot,
  });

  /** The message as it would go now: Send's, and what is saved to Drafts (where nothing is checked). */
  const message = (r: { to: Address[]; cc: Address[]; bcc: Address[] }, linked: DocsFile[]) => {
    const links = linksBlock(linked);
    return {
      to: r.to,
      ...(r.cc.length ? { cc: r.cc } : {}),
      ...(r.bcc.length ? { bcc: r.bcc } : {}),
      subject,
      // The links go after what was written, above the folded quote.
      html: live ? tightParagraphs(live.getHTML()) + links.html + (hiddenQuote ?? '') : links.html + (hiddenQuote ?? ''),
      text: (live?.getText({ blockSeparator: '\n' }) ?? '') + (links.text ? `\n\n${links.text}` : '') + (hiddenQuote ? `\n\n${quoteText(hiddenQuote)}` : ''),
      ...(initial.inReplyTo ? { inReplyTo: initial.inReplyTo } : {}),
      ...(initial.references?.length ? { references: initial.references } : {}),
    };
  };
  /** What is saved to Drafts: the message as it is, with the files that are ready. */
  const draftPayload = () => {
    const attached = files.filter((f) => !asLink(f) && f.status === 'ready' && f.file);
    const linked = files.flatMap((f) => (asLink(f) && f.docs ? [f.docs] : []));
    return { message: message(recipients(false), linked), files: attached.map((f) => ({ filename: f.name, contentType: f.type, file: f.file! })) };
  };

  // ---- Drafts: saved a moment after each change; Send, Leave in Drafts and Delete message settle it ----
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Changed since it was last saved. */
  const dirty = useRef(false);
  /** Sent, left in Drafts or deleted: nothing more is saved from here. */
  const finished = useRef(false);
  const latest = useRef({ draftPayload, empty, loading: false });
  latest.current = { draftPayload, empty, loading: files.some((f) => f.status === 'loading') };
  const stopTimer = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  const saveNow = () => {
    stopTimer();
    if (finished.current) return;
    // Files still arriving (a forward's, from Docs) go in the next save, once they are here.
    if (latest.current.loading) return void (timer.current = setTimeout(saveNow, AUTOSAVE_MS));
    if (!dirty.current || latest.current.empty()) return;
    dirty.current = false;
    void slot.save(latest.current.draftPayload());
  };
  const [edits, setEdits] = useState(0);
  useEffect(() => {
    if (!live) return;
    const bump = () => setEdits((n) => n + 1);
    live.on('update', bump);
    return () => void live.off('update', bump);
  }, [live]);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) return void (first.current = false);
    if (finished.current) return;
    dirty.current = true;
    stopTimer();
    timer.current = setTimeout(saveNow, AUTOSAVE_MS);
    // saveNow reads what is current through `latest`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edits, to, cc, bcc, subject, files, hiddenQuote, mode]);
  // Gone without Send, Leave or Delete (another message opened in its place, the page left): what changed goes to Drafts.
  // A layout effect, so the editor is still there to read.
  useLayoutEffect(
    () => () => {
      stopTimer();
      if (finished.current || !dirty.current) return;
      try {
        if (latest.current.empty()) return;
        const payload = latest.current.draftPayload();
        dirty.current = false;
        void slot.save(payload);
      } catch {
        // The editor already torn down (StrictMode's trial unmount): nothing changed to keep.
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const finish = () => {
    stopTimer();
    finished.current = true;
    onClose();
  };
  /** Close (X, Escape, the bin): nothing written goes at once; else ask whether to leave it in Drafts or delete it. */
  const requestClose = () => {
    if (!empty()) return setConfirming(true);
    // Nothing written. A draft opened to edit stays as it was (put back if a save had changed it); one this composer made goes.
    if (!slot.existing) void slot.discard();
    else if (slot.busy || dirty.current || slot.status !== 'idle') void slot.save(draftPayload());
    finish();
  };
  const leaveInDrafts = () => {
    setConfirming(false);
    if (dirty.current || !slot.ref) void slot.save(draftPayload());
    finish();
  };
  const deleteMessage = () => {
    setConfirming(false);
    void slot.discard();
    finish();
  };

  /** Checks what can be checked at once and hands the message over; what is wrong stays here, said above Send. */
  const send = async () => {
    if (sharing) return;
    setError(null);
    try {
      const r = recipients(true);
      if (r.to.length + r.cc.length + r.bcc.length === 0) throw new Error('Add at least one recipient.');
      const attached = files.filter((f) => !asLink(f));
      const linked = files.flatMap((f) => (asLink(f) && f.docs ? [f.docs] : []));
      if (attached.some((f) => f.status === 'loading')) throw new Error('Wait for the attachments to finish loading.');
      if (attached.some((f) => f.status === 'error')) throw new Error('An attachment could not be loaded. Remove it to send.');
      if (total > MAX_SEND_BYTES) throw new Error(`Messages can be at most 20 MB with their attachments (this one is ${fileSize(total)}).`);
      // A linked file of the sender's own is shared with the recipients who are members first (read only).
      const toShare = linked.filter((d) => !d.shared);
      if (toShare.length) {
        if (!workspace) throw new Error('Choose an organization to share the linked files in, or send them as attachments.');
        setSharing(true);
        try {
          const all = members ?? (await fetchMembers(workspace));
          const who = addressesOf(r).flatMap((a) => memberOf(a, all) ?? []);
          for (const d of toShare) await shareWith(d, who, workspace);
        } finally {
          setSharing(false);
        }
      }
      // The copy saved in Drafts goes once this is sent (a save under way is waited for, so it is the newest).
      stopTimer();
      finished.current = true;
      const saved = slot.busy ? await slot.settled() : slot.ref;
      onSend({
        accountId: account.id,
        message: { ...message(r, linked), ...(saved ? { replacesDraft: saved } : {}) },
        files: attached.map((f) => ({ filename: f.name, contentType: f.type, file: f.file! })),
        request: snapshot(r),
      });
    } catch (e) {
      finished.current = false;
      setError(e instanceof Error ? e.message : String(e));
      setFieldsOpen(true);
    }
  };

  /** The inline card's menu: the same message as a reply, a reply to all, or a forward. What was written stays. */
  const switchMode = (next: AnswerMode) => {
    if (next === mode || !request.remode) return;
    const d = request.remode(next);
    const written = bodyChanged();
    setMode(next);
    setInitial(d);
    setTo(d.to);
    setCc(d.cc);
    setBcc(d.bcc);
    setShowCc(d.cc.length + d.bcc.length > 0);
    setSubject(d.subject);
    setFieldsOpen(d.to.length + d.cc.length === 0);
    // The original's files go along with a forward only.
    setFiles((f) => f.filter((x) => !x.forwarded));
    if (d.forwardAttachments) loadForwarded(d.forwardAttachments);
    if (live && !written) {
      const s = fold(next, d.html);
      live.commands.setContent(s?.head ?? d.html);
      setHiddenQuote(s?.quote ?? null);
      baseline.current = live.getHTML();
    }
    if (d.to.length) live?.commands.focus('start');
  };

  useImperativeHandle(handle, () => ({ requestClose, isEmpty: empty, snapshot: () => snapshot(), addDocs: (list) => addFromDocs(list, true), focus: () => {
    root.current?.scrollIntoView?.({ block: 'nearest' });
    live?.commands.focus();
  } }));

  const answering = mode === 'reply' || mode === 'replyAll' || mode === 'forward';
  const ModeIcon = answering ? MODE_ICONS[mode] : Reply;
  const everyone = [...to, ...cc, ...bcc];

  const fields = (
    <>
      <AddressField
        label="To"
        value={to}
        onChange={setTo}
        autoFocus={to.length === 0}
        onPendingChange={(t) => (pending.current.to = t)}
        suggest={suggest}
        trailing={
          !showCc && (
            <button type="button" className="shrink-0 rounded px-1.5 py-0.5 text-[14px] text-muted hover:bg-hover hover:text-ink" onClick={() => setShowCc(true)}>
              Cc Bcc
            </button>
          )
        }
      />
      {showCc && (
        <>
          <AddressField label="Cc" value={cc} onChange={setCc} onPendingChange={(t) => (pending.current.cc = t)} suggest={suggest} />
          <AddressField label="Bcc" value={bcc} onChange={setBcc} onPendingChange={(t) => (pending.current.bcc = t)} suggest={suggest} />
        </>
      )}
    </>
  );

  return (
    <div
      ref={root}
      data-composer
      className={cn('relative flex min-h-0 flex-col', !inline && 'flex-1')}
      onKeyDown={(e) => {
        // Keys from the menus and the "Discard?" dialog (portals) reach here through React; they are theirs.
        if (!e.currentTarget.contains(e.target as Node) || confirming) return;
        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
          e.preventDefault();
          void send();
        } else if (inline && e.key === 'Escape') {
          // (The editor marks Escape handled; an open list of suggested addresses keeps it, AddressField.tsx.)
          e.preventDefault();
          e.stopPropagation();
          requestClose();
        }
      }}
      // A file from Docs is the composer's before the editor sees it: the editor would type its address into the body.
      onDragOverCapture={(e) => {
        if (!hasFlowRef(e.dataTransfer) || e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'copy';
        setDragging(true);
      }}
      onDropCapture={(e) => {
        if (e.dataTransfer.files.length) return;
        const ref = readFlowRef(e.dataTransfer);
        if (ref?.app !== 'docs') return;
        e.preventDefault();
        e.stopPropagation();
        setDragging(false);
        addFromDocs([docsFileOfRef(ref)], true);
      }}
      onDragOver={(e) => {
        // Files from the computer, or a file from Docs in the side panel (lib/flowRef.ts in @flow/suite-bar).
        if (e.dataTransfer.types.includes('Files') || hasFlowRef(e.dataTransfer)) {
          e.preventDefault();
          e.stopPropagation();
          e.dataTransfer.dropEffect = 'copy';
          setDragging(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={(e) => {
        setDragging(false);
        if (e.dataTransfer.files.length) {
          e.preventDefault();
          e.stopPropagation();
          addFiles(e.dataTransfer.files);
          return;
        }
        const ref = readFlowRef(e.dataTransfer);
        if (ref?.app !== 'docs') return;
        e.preventDefault();
        e.stopPropagation();
        addFromDocs([docsFileOfRef(ref)], true);
      }}
    >
      {header?.(TITLES[mode], requestClose, subject)}
      <div className={cn('flex min-h-0 flex-1 flex-col', collapsed && 'hidden')}>
      <div className={cn('flex min-h-0 flex-1 flex-col', inline ? 'px-3' : 'overflow-y-auto px-4')}>
        {inline ? (
          <div className="flex min-h-[40px] items-center gap-1 border-b border-hairline text-[14px]">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" aria-label={`${TITLES[mode]}: change`} title="Reply, Reply all or Forward" className="flex h-8 shrink-0 items-center gap-0.5 rounded-md px-1.5 text-muted hover:bg-hover hover:text-ink">
                  <ModeIcon className="size-4" />
                  <ChevronDown className="size-3.5" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {(['reply', 'replyAll', 'forward'] as const).map((m) => {
                  const Icon = MODE_ICONS[m];
                  return (
                    <DropdownMenuItem key={m} onSelect={() => switchMode(m)} disabled={!request.remode && m !== mode}>
                      <Icon /> {TITLES[m]}
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
            {!fieldsOpen && (
              <button type="button" aria-label="Edit recipients" className="min-w-0 flex-1 truncate rounded px-1 py-1 text-left text-ink hover:bg-hover" onClick={() => setFieldsOpen(true)}>
                {everyone.map(recipientText).join(', ')}
              </button>
            )}
            {fieldsOpen && <span className="text-muted">{TITLES[mode]}</span>}
          </div>
        ) : (
          <div className="flex min-h-[40px] items-center gap-2 border-b border-hairline px-1 text-[14px]">
            <span className="w-10 shrink-0 text-muted">From</span>
            <span className="truncate text-ink">{account.displayName ? `${account.displayName} <${account.email}>` : account.email}</span>
          </div>
        )}
        {fieldsOpen && fields}
        {!inline && (
          <div className="flex min-h-[40px] items-center border-b border-hairline px-1">
            <input aria-label="Subject" placeholder="Subject" value={subject} onChange={(e) => setSubject(e.target.value)} className="h-9 w-full bg-transparent text-sm outline-none placeholder:text-muted" />
          </div>
        )}
        <div className={cn('py-2', inline ? 'max-h-[60vh] min-h-[120px] overflow-y-auto' : 'min-h-0 flex-1')}>
          <EditorArea editor={editor} />
          {hiddenQuote && <QuoteToggle open={false} onClick={showQuote} className="mx-1 mb-1" />}
        </div>
        {files.length > 0 && (
          <div className="flex flex-wrap gap-2 pb-3">
            {files.map((f) => (
              <span key={f.id} className={cn('inline-flex max-w-[320px] items-center gap-2 rounded-lg border border-border bg-panel px-2.5 py-1.5 text-[14px]', f.status === 'error' && !asLink(f) && 'border-danger/40 text-danger')}>
                {asLink(f) ? <Link2 className="size-3.5 text-primary" /> : f.status === 'loading' ? <Loader2 className="size-3.5 animate-spin text-muted" /> : <Paperclip className="size-3.5 text-muted" />}
                <span className="min-w-0 truncate">{asLink(f) && f.docs ? f.docs.name : f.name}</span>
                {!asLink(f) && <span className="shrink-0 text-xs text-muted">{f.status === 'error' ? 'failed' : fileSize(f.size)}</span>}
                {f.docs && (
                  <button
                    type="button"
                    className="shrink-0 rounded px-1 text-xs font-medium text-primary hover:bg-row-selected"
                    title={asLink(f) ? 'Sent as a link to the file in Docs, shared with the recipients. Click to attach a copy instead.' : 'Attached as a copy. Click to send a link to the file in Docs instead.'}
                    onClick={() => setFiles((all) => all.map((x) => (x.id === f.id ? { ...x, pick: asLink(f) ? 'attachment' : 'link' } : x)))}
                  >
                    {asLink(f) ? 'Link' : 'Attachment'}
                  </button>
                )}
                <button type="button" className="rounded p-0.5 text-muted hover:bg-row-selected hover:text-ink" aria-label={`Remove ${f.name}`} onClick={() => setFiles((all) => all.filter((x) => x.id !== f.id))}>
                  <X className="size-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>
      {dragging && <div className="pointer-events-none absolute inset-0 z-10 m-2 flex items-center justify-center rounded-xl border-2 border-dashed border-primary bg-selected-blue/80 text-sm font-medium text-primary">Drop to add to the message</div>}
      {error && (
        <div role="alert" className="mx-4 mb-2 rounded-lg border border-danger/30 bg-danger/5 px-3 py-2 text-[14px] text-danger">
          {error}
        </div>
      )}
      <div className={cn('flex shrink-0 flex-wrap items-center gap-2 px-3 py-2', !inline && 'border-t border-hairline')}>
        <Button onClick={() => void send()} disabled={sharing} className="rounded-full px-5" title="Send (⌘Enter)">
          {sharing ? <Loader2 className="animate-spin" /> : <Send />}
          {sharing ? 'Sharing…' : 'Send'}
        </Button>
        <EditorToolbar editor={editor} />
        <input ref={fileInput} type="file" multiple hidden onChange={(e) => (e.target.files && addFiles(e.target.files), (e.target.value = ''))} />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" title="Attach files" aria-label="Attach files">
              <Paperclip />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="top">
            <DropdownMenuItem onSelect={() => fileInput.current?.click()}>
              <Upload />
              Upload from computer
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setPicking(true)}>
              <FileText />
              From Docs…
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <span className={cn('text-xs text-muted', total > MAX_SEND_BYTES && 'text-danger')}>{total > 0 && `${fileSize(total)} of 20 MB`}</span>
        <span role="status" className={cn('ml-auto text-xs text-muted', saveStatus === 'error' && 'text-danger')} data-draft-status={saveStatus}>
          {SAVE_STATUS[saveStatus]}
        </span>
        <Button variant="ghost" size="icon-sm" title="Delete" aria-label="Delete draft" onClick={requestClose}>
          <Trash2 />
        </Button>
      </div>
      </div>
      {picking && <DocsPicker onPick={addFromDocs} onClose={() => setPicking(false)} />}
      {confirming && (
        <Dialog open onOpenChange={(o) => !o && setConfirming(false)}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle>Leave this message in Drafts?</DialogTitle>
              <DialogDescription>It is saved in Drafts, where you can open it to finish it later. Or delete it now.</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" className="text-danger hover:text-danger" onClick={deleteMessage}>
                Delete message
              </Button>
              <Button autoFocus onClick={leaveInDrafts}>
                Leave in Drafts
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
