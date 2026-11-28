/* eslint-disable no-script-url -- Rejection fixture, never executed. */
import { describe, it, expect } from 'vitest';
import { Tree } from './tree';
import { inputs } from './protocol';

describe('bookmark mutation boundaries', () => {
  const tree = new Tree(
    [
      {
        id: '0',
        title: '',
        children: [
          {
            id: '1',
            parentId: '0',
            title: 'Bar',
            children: [
              {
                id: '10',
                parentId: '1',
                title: 'Parent',
                children: [
                  {
                    id: '11',
                    parentId: '10',
                    title: 'Locked',
                    children: [
                      { id: '12', parentId: '11', title: 'Child', url: 'https://example.org' },
                    ],
                  },
                ],
              },
              { id: '13', parentId: '1', title: 'Managed', unmodifiable: 'managed' },
            ],
          },
        ],
      },
    ],
    new Map([['11', 'hard']])
  );
  it('prevents moving a locked descendant, its ancestor, and writing into the locked folder', () => {
    expect(() => tree.source('12')).toThrow('LOCKED_FOLDER');
    expect(() => tree.source('10')).toThrow('LOCKED_FOLDER');
    expect(() => tree.destination('11')).toThrow('LOCKED_FOLDER');
  });
  it('allows creating under the bar but never moving the bar or managed nodes', () => {
    expect(tree.destination('1').id).toBe('1');
    expect(() => tree.source('1')).toThrow('PROTECTED_ROOT');
    expect(() => tree.source('13')).toThrow();
    expect(() => tree.destination('10', 0, '10')).toThrow();
    expect(() => tree.destination('1', 9)).toThrow();
  });
  it('rejects unsafe URLs, extra update fields and duplicate move targets', () => {
    expect(inputs.update_bookmark.safeParse({ id: '12', url: 'javascript:alert(1)' }).success).toBe(
      false
    );
    expect(inputs.update_bookmark.safeParse({ id: '12', parentId: '1' }).success).toBe(false);
    expect(inputs.preview_bulk_move.safeParse({ ids: ['12', '12'], parentId: '1' }).success).toBe(
      false
    );
  });
});
