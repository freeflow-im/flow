// Writing a message in a window on wide screens, the whole screen on narrow ones: New message, a saved draft opened to
// edit, and, on narrow screens, Reply, Reply all and Forward (wide screens answer in the conversation, InlineCompose.tsx).
// The composer itself is ComposeForm.tsx; this is its frame. Escape and the close button ask before dropping what was written.
// On wide screens the window is not modal: it sits at the window's bottom left, and stops short of the side panel
// (its width is --side-panel-width, SidePanel.tsx), so a file can be dragged from Docs while writing (side-panel.md §7).
// Minimized, it is only its title bar (the subject, once there is one) docked at the bottom, and the rest of Mail is free to
// use; the bar (or its expand button) opens it again as it was.
import { useId, useRef, useState, type ReactNode } from 'react';
import { Maximize2, Minus, X } from 'lucide-react';
import type { MailAccount } from '../api';
import type { ComposeRequest, Outgoing } from '../lib/compose';
import { cn } from '../lib/utils';
import { ComposeForm, TITLES, type ComposerHandle } from './ComposeForm';
import { Dialog, DialogContent, DialogTitle } from './ui/dialog';

export type { ComposeRequest } from '../lib/compose';

export function Compose({ account, request, narrow, onClose, onSend }: { account: MailAccount; request: ComposeRequest; narrow: boolean; onClose(): void; onSend(out: Outgoing): void }) {
  const form = useRef<ComposerHandle | null>(null);
  const titleId = useId();
  const [minimized, setMinimized] = useState(false);
  const iconButton = 'rounded-md p-1.5 text-muted hover:bg-hover hover:text-ink';
  const close = (
    onClick: () => void,
  ) => (
    <button type="button" onClick={onClick} className="rounded-md p-1.5 text-muted hover:bg-hover hover:text-ink" aria-label="Close">
      <X className="size-4" />
    </button>
  );
  const composer = (title: (text: string) => ReactNode, minimizable = false) => (
    <ComposeForm
      account={account}
      request={request}
      variant="dialog"
      handle={form}
      onClose={onClose}
      onSend={onSend}
      collapsed={minimizable && minimized}
      header={(text, onClick, subject) =>
        minimizable && minimized ? (
          <div className="flex h-11 shrink-0 items-center gap-1 bg-panel pl-4 pr-2">
            <button type="button" className="min-w-0 flex-1 truncate text-left text-[14px] font-semibold" onClick={() => setMinimized(false)} title="Expand">
              {subject.trim() || text}
            </button>
            <button type="button" onClick={() => setMinimized(false)} className={iconButton} aria-label="Expand" title="Expand">
              <Maximize2 className="size-4" />
            </button>
            {close(onClick)}
          </div>
        ) : (
          <div className="flex h-12 shrink-0 items-center gap-2 border-b border-hairline bg-panel px-4">
            {title(text)}
            {minimizable && (
              <button type="button" onClick={() => setMinimized(true)} className={iconButton} aria-label="Minimize" title="Minimize">
                <Minus className="size-4" />
              </button>
            )}
            {close(onClick)}
          </div>
        )
      }
    />
  );
  if (!narrow)
    return (
      <section
        role="dialog"
        aria-modal="false"
        aria-labelledby={titleId}
        data-minimized={minimized || undefined}
        className={cn(
          'fixed left-4 z-50 flex flex-col overflow-hidden border border-hairline bg-white text-ink shadow-[0_12px_48px_rgba(16,24,40,0.3)]',
          minimized ? 'bottom-0 rounded-t-xl border-b-0' : 'bottom-4 rounded-xl',
        )}
        style={
          minimized
            ? { width: 'min(320px, calc(100vw - 32px))' }
            : { width: 'min(720px, calc(100vw - var(--side-panel-width, 0px) - 32px))', minWidth: 'min(440px, calc(100vw - 32px))', height: 'min(720px, calc(100dvh - 88px))' }
        }
        onKeyDown={(e) => {
          if (minimized) return;
          // Not from the "Discard?" question (a portal, whose keys still reach here through React) or an open address
          // list (AddressField keeps its Escape).
          if (e.key !== 'Escape' || !e.currentTarget.contains(e.target as Node)) return;
          e.preventDefault();
          form.current?.requestClose();
        }}
      >
        {minimized && <span id={titleId} className="sr-only">{TITLES[request.mode]}</span>}
        {composer(
          (text) => (
            <h2 id={titleId} className="flex-1 text-[16px] font-semibold">
              {text}
            </h2>
          ),
          true,
        )}
      </section>
    );
  return (
    <Dialog open onOpenChange={(open) => !open && form.current?.requestClose()}>
      <DialogContent
        hideClose
        aria-describedby={undefined}
        onInteractOutside={(e) => e.preventDefault()}
        className={cn('gap-0 overflow-hidden p-0', 'left-0 top-0 h-dvh max-h-none w-screen max-w-none translate-x-0 translate-y-0 rounded-none border-0')}
      >
        {composer((text) => <DialogTitle className="flex-1 text-[16px] font-semibold">{text}</DialogTitle>)}
      </DialogContent>
    </Dialog>
  );
}
