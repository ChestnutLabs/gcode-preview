/**
 * normalizeFileColor: a colour read from a file is lowercase `#rrggbb` or `undefined`, and it never throws.
 * Literal expected values.
 */
import { describe, expect, it } from 'vitest';
import { normalizeFileColor } from '../index.js';

describe('normalizeFileColor', () => {
  it.each([
    ['#ABC', '#aabbcc'],
    ['#abc', '#aabbcc'],
    ['#09f', '#0099ff'],
    ['#000', '#000000'],
    ['#AbCdEf', '#abcdef'],
    ['#00ae42', '#00ae42'],
    ['#FFFFFF', '#ffffff'],
    ['336699', '#336699'],
    ['FF0000', '#ff0000'],
    ['#FF000080', '#ff0000'],
    ['#ff00ff80', '#ff00ff'],
    ['#00FF00FF', '#00ff00'],
    ['336699cc', '#336699'],
    ['  #ABC ', '#aabbcc'],
    ['\t#00ae42\n', '#00ae42']
  ])('%j → %s', (input, expected) => {
    expect(normalizeFileColor(input)).toBe(expected);
  });

  it.each([
    'red',
    '#zzz',
    '#12345',
    '',
    '   ',
    '#ffff',
    '#FF00008',
    '#FF0000800',
    '#1234567',
    '#ff00gg',
    '#',
    '##ff0000',
    'bad',
    'fed',
    'abc',
    '#ff 00 00',
    '0xff0000'
  ])('%j → undefined', (input) => {
    expect(normalizeFileColor(input)).toBeUndefined();
  });

  it.each([undefined, null, 3, 0xff0000, true, {}, ['#fff'], Symbol('x')])(
    'a non-string (%s) → undefined, without throwing',
    (input) => {
      expect(normalizeFileColor(input)).toBeUndefined();
    }
  );
});
