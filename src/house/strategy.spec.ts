import { pickCharacters, seatsToFill, targetBalance } from './strategy';

const configs = [
  { size: 2, betAmount: 10n },
  { size: 3, betAmount: 10n },
  { size: 5, betAmount: 5n },
  { size: 10, betAmount: 2n },
];

describe('targetBalance', () => {
  it('funds the first wallet for every room size', () => {
    expect(targetBalance(0, configs, 1n)).toBe(10n + 10n + 5n + 2n + 4n);
  });

  it('only funds later wallets for rooms they can sit in', () => {
    expect(targetBalance(1, configs, 1n)).toBe(10n + 5n + 2n + 3n);
    expect(targetBalance(4, configs, 1n)).toBe(2n + 1n);
    expect(targetBalance(9, configs, 1n)).toBe(0n);
  });
});

describe('seatsToFill', () => {
  it('fills the remaining seats and never goes negative', () => {
    expect(seatsToFill(5, 2)).toBe(3);
    expect(seatsToFill(2, 2)).toBe(0);
    expect(seatsToFill(2, 3)).toBe(0);
  });
});

describe('pickCharacters', () => {
  it('avoids characters already in the room', () => {
    const picked = pickCharacters([0, 1, 2], 4);
    expect(picked).toHaveLength(4);
    expect(new Set(picked).size).toBe(4);
    picked.forEach((id) => expect([0, 1, 2]).not.toContain(id));
  });

  it('falls back to repeats when the room has used most characters', () => {
    const picked = pickCharacters([0, 1, 2, 3, 4, 5, 6, 7], 3);
    expect(picked).toHaveLength(3);
  });
});
