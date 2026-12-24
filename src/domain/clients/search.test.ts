import { describe, expect, it } from 'vitest';
import { enoughToSearch, findClients, likelierToKeep, sameName, sameNameGroups } from './search';

const c = (name: string, phone = '') => ({ name, phone });
const clients = [
  c('Selam Bekele', '0911 22 33 44'),
  c('Hanna Tesfaye', '0922 55 66 77'),
  c('Yonas Alemu'),
  c('Meselech Abebe'),
  c('Sélamawit Girma'),
  c('Tsion Selassie'),
];
const names = (q: string, limit?: number) => findClients(clients, q, limit).map((x) => x.name);

describe('finding a client by what she types (decision 0109)', () => {
  it('waits for two letters, or three digits of a phone', () => {
    expect(enoughToSearch('s')).toBe(false);
    expect(enoughToSearch('se')).toBe(true);
    expect(enoughToSearch('09')).toBe(false);
    expect(enoughToSearch('091')).toBe(true);
    expect(names('s')).toEqual([]);
  });

  it('puts names that start with it first, then a later word, then anywhere; no case or accents', () => {
    expect(names('sel')).toEqual(['Selam Bekele', 'Sélamawit Girma', 'Tsion Selassie', 'Meselech Abebe']);
    expect(names('SELAM')).toEqual(['Selam Bekele', 'Sélamawit Girma']);
  });

  it('finds her by the start of each name typed', () => {
    expect(names('sel bek')).toEqual(['Selam Bekele']);
    expect(names('han tes')).toEqual(['Hanna Tesfaye']);
  });

  it('finds her by her phone, however it was written', () => {
    expect(names('0922')).toEqual(['Hanna Tesfaye']);
    expect(names('556 677')).toEqual(['Hanna Tesfaye']);
  });

  it('shows a few at most', () => {
    expect(names('e', 2)).toEqual([]);
    expect(names('se', 2)).toHaveLength(2);
  });

  it('finds no one for a name she does not have', () => {
    expect(names('Rahel')).toEqual([]);
  });
});

describe('the same name as a client (decision 0110)', () => {
  it('is the same name whatever the case, accents or spaces', () => {
    expect(sameName('Selam Bekele', '  selam   bekele ')).toBe(true);
    expect(sameName('Sélam Bekele', 'Selam Bekele')).toBe(true);
  });

  it('is not a name that only starts the same', () => {
    expect(sameName('Selam Bekele', 'Selam')).toBe(false);
  });

  it('is never an empty name', () => {
    expect(sameName('', '  ')).toBe(false);
  });
});

describe('clients that look added twice (decision 0111)', () => {
  const c = (id: string, name: string) => ({ id, name, phone: '' });

  it('groups clients with the same name, and only those', () => {
    const groups = sameNameGroups([
      c('1', 'Selam Bekele'),
      c('2', 'Hanna'),
      c('3', 'selam  bekele'),
      c('4', 'Abeba'),
      c('5', 'Abéba'),
      c('6', 'Selam'),
    ]);
    expect(groups.map((g) => g.map((x) => x.id))).toEqual([
      ['4', '5'],
      ['1', '3'],
    ]);
  });

  it('finds none when every name is different', () => {
    expect(sameNameGroups([c('1', 'Selam'), c('2', 'Hanna')])).toEqual([]);
  });
});

describe('which of two to offer to keep (decision 0111)', () => {
  const first = { id: 'first', orders: 1, addedAt: '2026-11-01T09:00:00Z' };
  const second = { id: 'second', orders: 1, addedAt: '2026-12-24T09:00:00Z' };

  it('is the one with more orders', () => {
    expect(likelierToKeep(first, { ...second, orders: 3 }).id).toBe('second');
  });

  it('is the one added first, when they have as many orders', () => {
    expect(likelierToKeep(first, second).id).toBe('first');
    expect(likelierToKeep(second, first).id).toBe('first');
  });
});
