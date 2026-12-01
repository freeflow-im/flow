// The assistant in Calendar: in the suite's dock (packages/suite-bar, AssistantDock.tsx), floating over the calendar or,
// anchored, a panel on the right as Mail's is (beside the calendar; over it on narrow screens). The chat's replies and tool labels are Docs' own (lib/docsAgent.ts); an event the assistant made or changed has "Open event",
// links to events in Calendar open their card here, and a delete the assistant asks for waits for Delete or Keep.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AlertCircle, CalendarDays, Check, Loader2, ImagePlus, Sparkles, X } from 'lucide-react';
import { AssistantDockControls, ChatHistoryNav, orgChatHistory, useAssistantDock, useAssistantModel, useIdleMinimize, useModelTooltip } from '@flow/suite-bar/assistant-dock';
import { useSuggestedPrompts } from '@flow/suite-bar';
import { eventOfLink, madeEventOf } from '../lib/assistant';
import { ChatMarkdown, IMAGE_MEDIA_TYPES, toolLabel, ToolPictures, CALENDAR_CHAT, type ChatItem, useImageAttachments } from '../lib/docsAgent';
import { cn } from '../lib/utils';
import { Button } from './ui/button';
import type { useCalendarAssistant } from '../hooks/assistant';

type ToolItem = Extract<ChatItem, { kind: 'tool' }>;

/** Calendar's own default for an open event, offered while the organization has not changed Calendar's prompts. */
const EVENT_SUGGESTIONS = ['Who is coming to this?', 'Move this to tomorrow at the same time', 'Find a time next week for a follow-up'];

export interface AssistantPanelProps {
  chat: ReturnType<typeof useCalendarAssistant>;
  /** The organization whose suggested prompts it offers (Admin → Prompts). */
  organizationId: string | null;
  /** The person's assistant's name ("Ada"), for the header; until it is known (or for none), "Assistant". */
  assistantName?: string | null;
  /** Whether an event's card is open (the suggestions are about it). */
  onEvent: boolean;
  /** Over the calendar, the whole width of a narrow screen, rather than beside it. */
  overlay: boolean;
  width: number;
  onClose(): void;
  onOpenEvent(id: string, start?: string): void;
}

export function AssistantPanel({ chat, organizationId, assistantName, onEvent, overlay, width, onClose, onOpenEvent }: AssistantPanelProps) {
  const suggestions = useSuggestedPrompts(organizationId, 'calendar', onEvent ? EVENT_SUGGESTIONS : undefined);
  const [draft, setDraft] = useState('');
  // Its name, and on hovering (or focusing) it, the organization's model, which every agent runs on.
  const name = assistantName?.trim() || 'Assistant';
  const modelTip = useModelTooltip(useAssistantModel(organizationId));
  const listRef = useRef<HTMLDivElement>(null);
  // Images for the next message: pasted (⌘V), dropped or picked (task #68).
  const images = useImageAttachments();
  const pickerRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const docked = useAssistantDock().placement === 'docked';
  // Floating and idle (no new text from either side), the panel minimizes to the pill; not while a turn runs or a question waits.
  useIdleMinimize([chat.items, draft, images.attachments], chat.running || !!chat.question);

  useEffect(() => inputRef.current?.focus(), []);
  useLayoutEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chat.items, chat.error, chat.running, chat.question]);
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [draft]);

  const submit = (text: string) => {
    if ((!text.trim() && !images.attachments.length) || chat.running) return;
    chat.send(text, images.attachments.map(({ mediaType, data }) => ({ mediaType, data })));
    setDraft('');
    images.clear();
  };
  const last = chat.items[chat.items.length - 1];
  const thinking = chat.running && last?.kind !== 'assistant' && !chat.question;

  return (
    <aside aria-label="Assistant" data-testid="calendar-assistant"
      {...images.dropProps} style={docked && !overlay ? { width } : undefined}
      className={cn('flex min-h-0 flex-col bg-white', images.dragging && 'ring-2 ring-inset ring-primary', !docked ? 'relative' : overlay ? 'absolute inset-0 z-30 shadow-xl' : 'relative shrink-0 border-l border-hairline')}>
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-hairline px-4">
        <Sparkles className="size-4 text-primary" />
        <span tabIndex={0} className="min-w-0 truncate text-[16px] font-semibold outline-none" data-testid="calendar-assistant-name" {...modelTip.trigger}>{name}</span>
        {modelTip.tooltip}
        <span className="flex-1" />
        <ChatHistoryNav history={orgChatHistory(organizationId, CALENDAR_CHAT)} busy={chat.running} refreshKey={`${organizationId}:${chat.items.length}:${chat.running}`} onReopened={chat.reload} />
        <Button variant="link" size="sm" className="h-7 px-1.5" onClick={() => void chat.reset()} disabled={chat.running || !chat.items.length} title="Start a new conversation">New chat</Button>
        <AssistantDockControls />
      </div>

      <div ref={listRef} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4 text-sm"
        onClickCapture={(e) => {
          // A link to an event in Calendar opens its card here.
          const a = (e.target as HTMLElement).closest('a');
          const id = a?.href ? eventOfLink(a.href) : null;
          if (!id) return;
          e.preventDefault();
          onOpenEvent(id);
        }}>
        {chat.items.length === 0 && (
          <div className="flex flex-col gap-2 text-muted">
            <p className="mb-1">Ask me about your calendar: what is coming up, when people are free, or to add, move or answer events. I say what I changed, and I ask before deleting anything.</p>
            {suggestions.map((s) => (
              <button key={s} type="button" className="rounded-lg border border-border px-3 py-2 text-left text-ink hover:bg-hover" onClick={() => submit(s)}>{s}</button>
            ))}
          </div>
        )}
        {chat.items.map((it, i) =>
          it.kind === 'user' ? (
            <div key={i} className="max-w-[85%] self-end whitespace-pre-wrap rounded-2xl bg-primary-tint px-3 py-2 text-ink"><UserImages images={it.images} />{it.text}</div>
          ) : it.kind === 'assistant' ? (
            <div key={i} className="text-ink"><ChatMarkdown text={it.text.trim()} /></div>
          ) : (
            <ToolRow key={it.id} item={it} onOpenEvent={onOpenEvent} />
          ),
        )}
        {chat.question && (
          <div role="alertdialog" aria-label="Confirm" className="flex flex-col gap-2 rounded-xl border border-border bg-panel p-3">
            <p className="text-ink">{chat.question.text}</p>
            <div className="flex gap-2">
              <Button size="sm" variant="destructive" autoFocus onClick={() => chat.question?.answer(true)}>Delete</Button>
              <Button size="sm" variant="outline" onClick={() => chat.question?.answer(false)}>Keep it</Button>
            </div>
          </div>
        )}
        {thinking && <div className="flex items-center gap-2 text-muted" aria-live="polite"><Loader2 className="size-4 animate-spin" /> Working…</div>}
        {chat.error && <div className="rounded-lg border border-danger/30 bg-danger/5 px-3 py-2 text-danger">{chat.error}</div>}
      </div>

      {(images.attachments.length > 0 || images.error) && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-hairline px-3 pt-3" data-testid="calendar-assistant-attachments">
          {images.attachments.map((img, i) => (
            <span key={i} className="relative">
              <img src={img.dataUrl} alt={`Attached image ${i + 1}`} className="size-14 rounded-md border border-border object-cover" />
              <button type="button" aria-label="Remove image" title="Remove" onClick={() => images.remove(i)} className="absolute -right-1.5 -top-1.5 grid size-5 place-items-center rounded-full bg-ink text-white">
                <X className="size-3" />
              </button>
            </span>
          ))}
          {images.error && <span className="text-[13px] text-danger">{images.error}</span>}
        </div>
      )}
      <form className="flex shrink-0 items-end gap-2 border-t border-hairline p-3" onSubmit={(e) => { e.preventDefault(); submit(draft); }}>
        <input
          ref={pickerRef}
          type="file"
          accept={[...IMAGE_MEDIA_TYPES].join(',')}
          multiple
          hidden
          data-testid="calendar-assistant-file"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = '';
            void images.attach(files);
          }}
        />
        <Button type="button" variant="ghost" size="icon" className="size-9 shrink-0 text-muted" onClick={() => pickerRef.current?.click()} disabled={chat.running || images.full} title="Attach an image (or paste a screenshot)" aria-label="Attach an image">
          <ImagePlus className="size-4" />
        </Button>
        <textarea ref={inputRef} rows={1} value={draft} aria-label="Message the assistant" placeholder={onEvent ? 'Ask about this event…' : 'Ask about your calendar…'}
          className="min-h-9 flex-1 resize-none rounded-lg border border-border px-3 py-2 text-sm outline-none focus:border-primary"
          onChange={(e) => setDraft(e.target.value)}
          onPaste={images.onPaste}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(draft); }
            if (e.key === 'Escape') onClose();
          }} />
        {chat.running ? <Button type="button" variant="outline" onClick={chat.stop}>Stop</Button> : <Button type="submit" disabled={!draft.trim() && !images.attachments.length}>Send</Button>}
      </form>
    </aside>
  );
}

/** A tool call: its label (Docs' describe.ts), and for an event made or changed, the way to it. */
function ToolRow({ item, onOpenEvent }: { item: ToolItem; onOpenEvent(id: string, start?: string): void }) {
  const made = madeEventOf(item);
  return (
    <div className="flex flex-col gap-1.5" title={item.error}>
      <div className={cn('flex items-center gap-2 text-[14px]', item.status === 'error' ? 'text-danger' : 'text-muted')}>
        {item.status === 'running' ? <Loader2 className="size-3.5 shrink-0 animate-spin" /> : item.status === 'ok' ? <Check className="size-3.5 shrink-0" /> : <AlertCircle className="size-3.5 shrink-0" />}
        <span>{toolLabel(item.name, item.input)}</span>
        {item.status === 'error' && <span className="text-[13px]">{item.error === 'Stopped' ? '· Stopped' : '· Failed'}</span>}
      </div>
      <ToolPictures images={item.images} />
      {made && (
        <Button size="sm" variant="secondary" className="self-start" onClick={() => onOpenEvent(made.id, made.start)}>
          <CalendarDays className="size-3.5" /> Open event
        </Button>
      )}
    </div>
  );
}

/** The images a message of the person's carried, above its text; each opens full size. */
function UserImages({ images }: { images?: string[] | undefined }) {
  if (!images?.length) return null;
  return (
    <div className="mb-1.5 flex flex-wrap justify-end gap-1.5">
      {images.map((src, j) => (
        <a key={j} href={src} target="_blank" rel="noreferrer" title="Open the image">
          <img src={src} alt={`Attached image ${j + 1}`} className="max-h-32 max-w-full rounded-md object-contain" />
        </a>
      ))}
    </div>
  );
}
