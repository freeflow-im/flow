// What a hosted agent asked in Chat is told about the asking message's attachments (Org.askAssistant, task #68): its
// pictures come with the turn as images; the other attachments, and those of the quoted messages, are only named.
import type { MessageDTO } from '@flow/shared';

/** A quoted message's attachments, named (` [attached: a.png, b.pdf]`): the turn sees only the asking message's pictures. */
export function attachedNote(files: Pick<MessageDTO['files'][number], 'name'>[] | undefined): string {
  return files?.length ? ` [attached: ${files.map((f) => f.name).join(', ')}]` : '';
}

/** What the prompt says about the asking message's attachments: its pictures come with it; the rest are only named. */
export function picturesNote(seen: { images: unknown[]; left: string[] }): string {
  const n = seen.images.length;
  const shown = n ? `The request came with ${n === 1 ? 'a picture' : `${n} pictures`}, attached here as ${n === 1 ? 'an image' : 'images'}: look at ${n === 1 ? 'it' : 'them'}.` : '';
  const left = seen.left.length ? `It also attached ${seen.left.join(', ')}, which you cannot see here.` : '';
  return [shown, left].filter(Boolean).join(' ');
}
