import { describe, expect, it } from 'vitest';
import { can, limits, PLAN_SUMMARY, UPGRADE_COPY } from '@/entitlements';

describe('entitlements', () => {
  it('gates every Pro feature on Free and allows it on Pro', () => {
    for (const f of ['subfolders', 'json-export', 'bulk-export', 'tags', 'notes'] as const) {
      expect(can('free', f)).toBe(false);
      expect(can('pro', f)).toBe(true);
      expect(UPGRADE_COPY[f].title.length).toBeGreaterThan(0);
    }
  });

  it('caps folders and results from inside chats on Free only', () => {
    expect(limits('free')).toEqual({ folders: 5, contentResults: 5 });
    expect(limits('pro')).toEqual({
      folders: Number.POSITIVE_INFINITY,
      contentResults: Number.POSITIVE_INFINITY,
    });
    expect(UPGRADE_COPY['search-results'].title).toContain('5 matches');
  });

  it('describes both plans', () => {
    expect(PLAN_SUMMARY.free).toContain('title search + 5 results from inside chats');
    expect(PLAN_SUMMARY.pro).toContain('sub-folders');
  });
});
