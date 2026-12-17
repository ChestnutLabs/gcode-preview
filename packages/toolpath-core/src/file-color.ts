/**
 * Clean a colour read from a FILE (a slicer's `filament_colour`, a container setting): lowercase `#rrggbb`, or
 * `undefined` when the value is not a usable colour. It never throws, whatever it is given.
 *
 * The accepted forms, after trimming surrounding whitespace, with hex digits in either case:
 *
 * - `#rgb` (the `#` is required): `#ABC` is `#aabbcc`;
 * - `#rrggbb` and `rrggbb` (the `#` is optional for six digits): `336699` is `#336699`;
 * - `#rrggbbaa` and `rrggbbaa`: the alpha is dropped, so `#FF000080` is `#ff0000`.
 *
 * Everything else is `undefined`: a name (`red`), a non-hex digit (`#zzz`), a wrong length (`#12345`,
 * `#ffff`, nine digits), a bare three digits (`bad` is a word, not a colour), an empty string, and any value
 * that is not a string. Use it to clean a palette before passing it on: the result is always
 * `^#[0-9a-f]{6}$` or `undefined`.
 */
export function normalizeFileColor(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const m = /^(?:#([0-9a-f]{3})|#?([0-9a-f]{6})(?:[0-9a-f]{2})?)$/i.exec(value.trim());
  if (m === null) return undefined;
  if (m[1] !== undefined) {
    const h = m[1].toLowerCase();
    return `#${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}`;
  }
  return `#${m[2].toLowerCase()}`;
}
