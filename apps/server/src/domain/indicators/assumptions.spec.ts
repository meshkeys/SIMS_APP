import {
  assumptionWords,
  holds,
  stateFor,
  transition,
  valueWords,
} from './assumptions.js';

describe('assumptions', () => {
  it('holds at the threshold itself, in either direction', () => {
    expect(holds('AT_MOST', 1600, 1600)).toBe(true);
    expect(holds('AT_MOST', 1600, 1600.01)).toBe(false);
    expect(holds('AT_LEAST', 60, 60)).toBe(true);
    expect(holds('AT_LEAST', 60, 59.9)).toBe(false);
  });

  it('has no state without a value', () => {
    expect(stateFor('AT_MOST', 1600, null)).toBe('NO_DATA');
    expect(stateFor('AT_MOST', 1600, { value: 1500 })).toBe('HOLDS');
    expect(stateFor('AT_MOST', 1600, { value: 1650 })).toBe('BROKEN');
  });

  it('tells of a break once, and of holding again only after a break', () => {
    expect(transition('HOLDS', 'BROKEN')).toBe('BROKE');
    expect(transition('NO_DATA', 'BROKEN')).toBe('BROKE');
    expect(transition('BROKEN', 'BROKEN')).toBeNull();
    expect(transition('BROKEN', 'HOLDS')).toBe('HOLDS_AGAIN');
    expect(transition('NO_DATA', 'HOLDS')).toBeNull();
    expect(transition('BROKEN', 'NO_DATA')).toBeNull();
  });

  it('words an assumption as the client shows values', () => {
    expect(valueWords(34.6, '%')).toBe('34.6%');
    expect(
      assumptionWords({
        indicator: { name: 'Naira per US dollar', unit: '₦ per $' },
        direction: 'AT_MOST',
        threshold: 1600,
      }),
    ).toBe('Naira per US dollar stays at or below 1,600 ₦ per $');
  });
});
