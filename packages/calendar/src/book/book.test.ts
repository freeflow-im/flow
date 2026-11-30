import { describe, expect, it } from 'vitest';
import { agentInstructions } from './agent';
import { routeOf, type PageInfo } from './api';
import { addMonths, dateIn, googleLink, icsOf, monthCells } from './time';

describe('the guest page', () => {
  it('reads a page link and a booking link from the address, and nothing else', () => {
    expect(routeOf('/calendar/book/k7mq-x3vd-p9tr')).toEqual({ kind: 'page', base: '/v1/book/k7mq-x3vd-p9tr' });
    expect(routeOf('/calendar/book/m/AbCdEfGhIjKlMnOpQrSt_-')).toEqual({ kind: 'manage', base: '/v1/book/m/AbCdEfGhIjKlMnOpQrSt_-' });
    expect(routeOf('/calendar/book/')).toBeNull();
    expect(routeOf('/calendar/book/a/b/c')).toBeNull();
    expect(routeOf('/calendar/book/..%2Fv1')).toBeNull();
  });

  it('lays a month out Sunday first and steps months across the year', () => {
    const cells = monthCells('2026-11');
    expect(cells[0]).toBe('2026-11-01'); // 1 November 2026 is a Sunday
    expect(cells).toHaveLength(30);
    expect(monthCells('2026-12').slice(0, 3)).toEqual([null, null, '2026-12-01']);
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2027-01', -1)).toBe('2026-12');
    expect(dateIn(Date.parse('2026-11-17T07:30:00Z'), 'America/Los_Angeles')).toBe('2026-11-16');
  });

  it('makes an .ics and a Google link for the meeting', () => {
    const b = { id: 'b1', title: 'Chat, quick', ownerName: 'Ann', start: '2026-11-16T17:00:00.000Z', end: '2026-11-16T17:30:00.000Z', location: null };
    expect(icsOf(b)).toContain('DTSTART:20261116T170000Z\r\nDTEND:20261116T173000Z\r\nSUMMARY:Chat\\, quick with Ann');
    expect(googleLink(b)).toContain('dates=20261116T170000Z%2F20261116T173000Z');
  });

  it('writes agent instructions that name the schedule and the booking call for this page', () => {
    const page = { ownerName: 'Ann Lee', title: '30 Minute Meet', durations: [30, 60] } as PageInfo;
    const text = agentInstructions('https://app.freeflow.im/calendar/book/k7mq-x3vd-p9tr?month=2026-12#x', page);
    expect(text).toContain('https://app.freeflow.im/calendar/book/k7mq-x3vd-p9tr.json?tz=');
    expect(text).toContain('POST https://app.freeflow.im/v1/book/k7mq-x3vd-p9tr');
    expect(text).toContain('Ann Lee ("30 Minute Meet")');
    expect(text).toContain('(30, 60 minutes)');
    expect(text).not.toContain('month=');
    // Cloudflare refuses some default user agents (Python-urllib: 403, error 1010) before the Worker.
    expect(text).toContain('User-Agent: FreeFlow-Booking-Agent/1.0');
  });
});
