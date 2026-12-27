import { describe, expect, it } from 'vitest';
import { pickDesk } from './layout';

const desks = [
  { id: 'mine', team: null },
  { id: 'd1', team: 'design' },
  { id: 'd2', team: 'design' },
  { id: 'p1', team: 'platform' },
];

describe('pickDesk', () => {
  it('keeps the desk someone already has', () => {
    expect(pickDesk(desks, new Set(['mine']), 'design', 'd2')).toBe('d2');
  });
  it('moves on when the desk they had is now taken', () => {
    expect(pickDesk(desks, new Set(['mine', 'd1']), 'design', 'd1')).toBe('d2');
  });
  it('never offers a desk in another team', () => {
    expect(pickDesk(desks, new Set(['mine']), 'platform')).toBe('p1');
  });
  it('offers nothing when the team is full', () => {
    expect(pickDesk(desks, new Set(['mine', 'd1', 'd2']), 'design')).toBeNull();
  });
});
