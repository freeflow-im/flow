// What a hosted agent asked in Chat is told about attachments (task #68).
import { describe, expect, it } from 'vitest';
import { attachedNote, picturesNote } from './agentPictures';

describe('a Chat message’s attachments in a hosted agent’s prompt', () => {
  it('says the asking message’s pictures come with it, and names what it cannot see', () => {
    expect(picturesNote({ images: [{}], left: [] })).toBe('The request came with a picture, attached here as an image: look at it.');
    expect(picturesNote({ images: [{}, {}], left: ['notes.pdf'] })).toBe('The request came with 2 pictures, attached here as images: look at them. It also attached notes.pdf, which you cannot see here.');
    expect(picturesNote({ images: [], left: [] })).toBe('');
  });

  it('names a quoted message’s attachments, and nothing for none', () => {
    expect(attachedNote([{ name: 'image.png' }, { name: 'plan.pdf' }])).toBe(' [attached: image.png, plan.pdf]');
    expect(attachedNote([])).toBe('');
    expect(attachedNote(undefined)).toBe('');
  });
});
