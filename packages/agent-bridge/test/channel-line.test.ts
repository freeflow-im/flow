// list_channels carries the server's link to each channel (task #71), so an agent never has to make one up.
import { describe, expect, it } from 'vitest';
import { channelListLine } from '../src/mcp-server.js';

const chan = {
  id: 'c1',
  name: 'task-71',
  kind: 'standard' as const,
  isPrivate: false,
  isMember: true,
  parentId: null,
  topic: 'web urls',
};

describe('channelListLine', () => {
  it('ends with the channel’s web link when the server sends one', () => {
    const webUrl = 'https://app.freeflow.im/chat/?open=channel:c1';
    expect(channelListLine({ ...chan, webUrl }, new Map())).toBe(`c1  #task-71  [public, member] — web urls  ${webUrl}`);
  });

  it('shows no link at all against a server that sends none, rather than guessing one', () => {
    expect(channelListLine(chan, new Map())).toBe('c1  #task-71  [public, member] — web urls');
  });

  it('names the parent', () => {
    expect(channelListLine({ ...chan, parentId: 'p1', topic: null }, new Map([['p1', '#builds']]))).toBe('c1  #task-71  [public, member]  under #builds');
  });
});
