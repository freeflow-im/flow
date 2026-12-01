// Images for the next message of an assistant panel that is not Docs' own (Mail's and Calendar's, task #68): pasted
// (⌘V), dropped or picked, prepared as Docs' panel prepares them (images.ts), at most MAX_IMAGES_PER_MESSAGE, shown as
// thumbnails until sent. The panel draws them; this keeps the list and the paste and drop handlers.
import { useCallback, useRef, useState, type ClipboardEvent, type DragEvent } from 'react';
import { MAX_IMAGES_PER_MESSAGE } from '../../../shared/agent/protocol.ts';
import { imageFiles, prepareImage, type PreparedImage } from './images.ts';

export function useImageAttachments(prepare: (file: File) => Promise<PreparedImage> = prepareImage) {
  const [attachments, setAttachments] = useState<PreparedImage[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  // How many are attached now, for an attach that runs before the render after the last one.
  const count = useRef(0);
  count.current = attachments.length;

  /** Adds images, at most MAX_IMAGES_PER_MESSAGE in all; the rest are left out, and `error` says so. */
  const attach = useCallback(
    async (files: File[]) => {
      if (!files.length) return;
      setError(null);
      const room = MAX_IMAGES_PER_MESSAGE - count.current;
      if (room <= 0) return setError(`At most ${MAX_IMAGES_PER_MESSAGE} images per message.`);
      try {
        const prepared = await Promise.all(files.slice(0, room).map(prepare));
        setAttachments((prev) => [...prev, ...prepared].slice(0, MAX_IMAGES_PER_MESSAGE));
        if (files.length > room) setError(`Only ${MAX_IMAGES_PER_MESSAGE} images fit in one message; the rest were left out.`);
      } catch {
        setError('That image could not be read.');
      }
    },
    [prepare],
  );
  const remove = useCallback((i: number) => setAttachments((prev) => prev.filter((_, j) => j !== i)), []);
  const clear = useCallback(() => {
    setAttachments([]);
    setError(null);
  }, []);

  /** For the message box: a pasted image is attached rather than pasted as text. */
  const onPaste = useCallback(
    (e: ClipboardEvent) => {
      const files = imageFiles(e.clipboardData);
      if (!files.length) return;
      e.preventDefault();
      void attach(files);
    },
    [attach],
  );
  /** For the panel: images dropped anywhere on it are attached. */
  const dropProps = {
    onDragOver: (e: DragEvent) => {
      if (!Array.from(e.dataTransfer.types).includes('Files')) return;
      e.preventDefault();
      setDragging(true);
    },
    onDragLeave: (e: DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
    },
    onDrop: (e: DragEvent) => {
      setDragging(false);
      const files = imageFiles(e.dataTransfer);
      if (!files.length) return;
      e.preventDefault();
      void attach(files);
    },
  };
  return { attachments, error, dragging, full: attachments.length >= MAX_IMAGES_PER_MESSAGE, attach, remove, clear, onPaste, dropProps };
}
