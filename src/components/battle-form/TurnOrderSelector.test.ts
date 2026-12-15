import { describe, expect, it } from 'vitest';
import { getNextToggleSelection } from './turnOrderSelection';

describe('getNextToggleSelection', () => {
  it('選択済みの値を再選択すると解除する', () => {
    expect(getNextToggleSelection('first', 'first')).toBeNull();
  });

  it('別の値を選択するとその値に切り替える', () => {
    expect(getNextToggleSelection('first', 'second')).toBe('second');
  });

  it('未選択のときは選択した値を返す', () => {
    expect(getNextToggleSelection<'heads' | 'tails'>(null, 'tails')).toBe('tails');
  });
});
