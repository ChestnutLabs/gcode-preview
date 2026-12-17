/**
 * Plate number + display name (AnyBridge ask 2). `number` is the N of `plate_N.gcode` as a number;
 * `displayName` is `plater_name` from `Metadata/model_settings.config`, matched by `plater_id`. The configs
 * here are hand-built in the Bambu/Orca shape (no corpus file carries plate names). Literal expectations.
 */
import { describe, expect, it } from 'vitest';
import { openGcode3mf } from '../index';
import { buildZip, type BuildEntry } from './zip-builder';

const CONFIG = 'Metadata/model_settings.config';
const gcode = (n: string): BuildEntry => ({ name: `Metadata/plate_${n}.gcode`, data: `; ${n}\n`, deflate: true });
const cfg = (text: string): BuildEntry => ({ name: CONFIG, data: text, deflate: true });
const plateXml = (id: string, name?: string): string =>
  `<plate><metadata key="plater_id" value="${id}"/>` +
  (name === undefined ? '' : `<metadata key="plater_name" value="${name}"/>`) +
  `<metadata key="locked" value="false"/></plate>`;
const config = (...plates: string[]): string => `<?xml version="1.0"?><config>${plates.join('')}</config>`;
const open = (entries: BuildEntry[]) => openGcode3mf(buildZip(entries).bytes);
const names = async (entries: BuildEntry[]) => (await open(entries)).plates.map((p) => p.displayName);

describe('plate number', () => {
  it('is the N of plate_N as a number, in numeric order (2 before 10), not the index', async () => {
    const o = await open([gcode('10'), gcode('3'), gcode('1')]);
    expect(o.plates.map((p) => [p.index, p.number])).toEqual([
      [0, 1],
      [1, 3],
      [2, 10]
    ]);
  });

  it('drops leading zeros', async () => {
    expect((await open([gcode('007')])).plates[0].number).toBe(7);
  });

  it('is absent, not a made-up value, when the digits are not a safe integer', async () => {
    const o = await open([gcode('1'), gcode('9'.repeat(30))]);
    expect(o.plates.map((p) => p.number)).toEqual([1, undefined]);
    expect('number' in o.plates[1]).toBe(false);
  });
});

describe('plate displayName from model_settings.config', () => {
  it('is matched by plater_id to the plate number, not the index', async () => {
    const entries = [gcode('1'), gcode('3'), cfg(config(plateXml('3', 'Lid'), plateXml('1', 'Base')))];
    expect(await names(entries)).toEqual(['Base', 'Lid']);
  });

  it('reads the multi-line shape OrcaSlicer 2.4.2 writes (CRLF, indented, model_instance children)', async () => {
    // Plate block copied in shape (ids and values re-typed) from a real OrcaSlicer 2.4.2 project's model_settings.config.
    const real = (id: string, name: string): string =>
      [
        '  <plate>',
        `    <metadata key="plater_id" value="${id}"/>`,
        `    <metadata key="plater_name" value="${name}"/>`,
        '    <metadata key="locked" value="false"/>',
        '    <metadata key="filament_map_mode" value="Auto For Flush"/>',
        '    <metadata key="gcode_file" value=""/>',
        '    <model_instance>',
        '      <metadata key="object_id" value="2"/>',
        '      <metadata key="instance_id" value="0"/>',
        '    </model_instance>',
        '  </plate>'
      ].join('\r\n');
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\r\n<config>\r\n${real('1', '')}\r\n${real('2', 'Gears')}\r\n</config>\r\n`;
    expect(await names([gcode('1'), gcode('2'), cfg(xml)])).toEqual([undefined, 'Gears']);
  });

  it('is undefined when the file has no model_settings.config, and the key is then absent', async () => {
    const o = await open([gcode('1')]);
    expect(o.plates[0].displayName).toBeUndefined();
    expect('displayName' in o.plates[0]).toBe(false);
    expect(o.metadata.warnings).toEqual([]);
  });

  it('is undefined for an empty name, a plate without a name, and an id with no plate', async () => {
    const entries = [
      gcode('1'),
      gcode('2'),
      gcode('3'),
      cfg(config(plateXml('1', ''), plateXml('2'), plateXml('9', 'Ghost')))
    ];
    expect(await names(entries)).toEqual([undefined, undefined, undefined]);
  });

  it('decodes XML entities and removes control characters', async () => {
    const entries = [
      gcode('1'),
      gcode('2'),
      cfg(
        config(
          plateXml('1', 'A &amp; B &lt;1&gt; &quot;x&quot; &#65;&#x42; &#0; &bogus;'),
          plateXml('2', 'a&#10;b&#7;c')
        )
      )
    ];
    expect(await names(entries)).toEqual(['A & B <1> "x" AB &#0; &bogus;', 'abc']);
  });

  it('decodes multi-digit references, and leaves out-of-range or surrogate ones as written', async () => {
    const entries = [
      gcode('1'),
      cfg(config(plateXml('1', 'P&#8364; &#x20AC; &#x1F600; &#1114112; &#xD800; &#99999999;')))
    ];
    expect(await names(entries)).toEqual(['P€ € \u{1F600} &#1114112; &#xD800; &#99999999;']);
  });

  it('trims, and caps a name at 256 characters', async () => {
    const entries = [gcode('1'), gcode('2'), cfg(config(plateXml('1', '  Padded  '), plateXml('2', 'x'.repeat(300))))];
    const got = await names(entries);
    expect(got[0]).toBe('Padded');
    expect(got[1]).toBe('x'.repeat(256));
  });

  it('caps by code points: 255 x + U+1F600 keeps the whole emoji, no lone surrogate', async () => {
    const got = await names([gcode('1'), cfg(config(plateXml('1', `${'x'.repeat(255)}&#x1F600;&#x1F600;`)))]);
    expect(got[0]).toBe(`${'x'.repeat(255)}\u{1F600}`);
    expect(got[0]?.length).toBe(257);
    expect(got[0]?.isWellFormed()).toBe(true);
  });

  it('removes C1 control characters too (U+0080-U+009F)', async () => {
    expect(await names([gcode('1'), cfg(config(plateXml('1', 'a&#133;b&#x9b;c&#128;d&#159;e&#160;f')))])).toEqual([
      'abcde f'
    ]);
  });

  it('keeps the first name for a repeated plater_id', async () => {
    const entries = [gcode('1'), cfg(config(plateXml('1', 'First'), plateXml('1', 'Second')))];
    expect(await names(entries)).toEqual(['First']);
  });

  it('only double-quoted attributes count (the slicers write double quotes)', async () => {
    const xml = `<config><plate><metadata key='plater_id' value='1'/><metadata key='plater_name' value='Q'/></plate></config>`;
    expect(await names([gcode('1'), cfg(xml)])).toEqual([undefined]);
  });

  it('an unclosed <plate> yields no names and does not fail the open', async () => {
    const o = await open([gcode('1'), cfg('<config><plate><metadata key="plater_id" value="1"/>')]);
    expect(o.plates[0].displayName).toBeUndefined();
    expect(o.plates).toHaveLength(1);
  });

  it('a config over maxMetadataBytes is skipped with a metadata-truncated warning', async () => {
    const o = await openGcode3mf(buildZip([gcode('1'), cfg(config(plateXml('1', 'Big')))]).bytes, {
      maxMetadataBytes: 64
    });
    expect(o.plates[0].displayName).toBeUndefined();
    expect(o.metadata.warnings).toEqual([
      { code: 'metadata-truncated', message: 'model_settings.config exceeds maxMetadataBytes; skipped' }
    ]);
  });

  it('a names read that would starve the plate stream is skipped with a warning (plate 850, config 511, total 950)', async () => {
    const plate: BuildEntry = { name: 'Metadata/plate_1.gcode', data: `${'g'.repeat(849)}\n`, deflate: true };
    const text = config(plateXml('1', 'Base')).padEnd(511, ' ');
    expect(text.length).toBe(511);
    const bytes = buildZip([plate, cfg(text)]).bytes;
    const o = await openGcode3mf(bytes, { maxExpandedBytesTotal: 950 });
    expect(o.plates[0].displayName).toBeUndefined();
    expect(o.metadata.warnings).toEqual([
      {
        code: 'metadata-truncated',
        message: 'model_settings.config skipped: with the largest plate it would exceed maxExpandedBytesTotal'
      }
    ]);
    const reader = o.openPlate(0).getReader();
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
    }
    expect(total).toBe(850);
    // Control: a total that fits both reads the name, no warning.
    const roomy = await openGcode3mf(bytes, { maxExpandedBytesTotal: 1361 });
    expect(roomy.plates[0].displayName).toBe('Base');
    expect(roomy.metadata.warnings).toEqual([]);
  });

  it('the skip check uses the LARGEST plate, not the first or smallest (plates 100 and 850, config 511, total 950)', async () => {
    const small: BuildEntry = { name: 'Metadata/plate_1.gcode', data: `${'g'.repeat(99)}\n`, deflate: true };
    const large: BuildEntry = { name: 'Metadata/plate_2.gcode', data: `${'g'.repeat(849)}\n`, deflate: true };
    const text = config(plateXml('1', 'Base')).padEnd(511, ' ');
    const o = await openGcode3mf(buildZip([small, large, cfg(text)]).bytes, { maxExpandedBytesTotal: 950 });
    expect(o.plates.map((p) => p.displayName)).toEqual([undefined, undefined]);
    expect(o.metadata.warnings).toEqual([
      {
        code: 'metadata-truncated',
        message: 'model_settings.config skipped: with the largest plate it would exceed maxExpandedBytesTotal'
      }
    ]);
  });

  const drain = async (o: Awaited<ReturnType<typeof openGcode3mf>>): Promise<number> => {
    const reader = o.openPlate(0).getReader();
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
    }
    return total;
  };
  const plate850: BuildEntry = { name: 'Metadata/plate_1.gcode', data: `${'g'.repeat(849)}\n`, deflate: true };
  const settings198: BuildEntry = {
    name: 'Metadata/project_settings.config',
    data: '{"printer_model":"X1C"}'.padEnd(198, ' '),
    deflate: true
  };
  const names511 = (): BuildEntry => cfg(config(plateXml('1', 'Base')).padEnd(511, ' '));

  it('the names skip counts what project_settings.config already spent (settings 198 + names 511 + plate 850, total 1400)', async () => {
    const bytes = buildZip([plate850, settings198, names511()]).bytes;
    const o = await openGcode3mf(bytes, { maxExpandedBytesTotal: 1400 });
    expect(o.plates[0].displayName).toBeUndefined();
    expect(o.metadata.raw.printer_model).toBe('X1C'); // settings 198 + 850 = 1048 fits: still read
    expect(o.metadata.warnings).toEqual([
      {
        code: 'metadata-truncated',
        message: 'model_settings.config skipped: with the largest plate it would exceed maxExpandedBytesTotal'
      }
    ]);
    expect(await drain(o)).toBe(850);
    // Control: 198 + 511 + 850 = 1559 fits everything.
    const roomy = await openGcode3mf(bytes, { maxExpandedBytesTotal: 1559 });
    expect(roomy.plates[0].displayName).toBe('Base');
    expect(roomy.metadata.warnings).toEqual([]);
    expect(await drain(roomy)).toBe(850);
  });

  it('a tight total skips project_settings.config with a warning and the plate still streams (settings 198, plate 850, total 1000)', async () => {
    const bytes = buildZip([plate850, settings198]).bytes;
    const o = await openGcode3mf(bytes, { maxExpandedBytesTotal: 1000 });
    expect(o.metadata.raw).toEqual({});
    expect(o.metadata.warnings).toEqual([
      {
        code: 'metadata-truncated',
        message: 'project_settings.config skipped: with the largest plate it would exceed maxExpandedBytesTotal'
      }
    ]);
    expect(await drain(o)).toBe(850);
    // Control: 198 + 850 = 1048 fits, so the settings are read and nothing warns.
    const roomy = await openGcode3mf(bytes, { maxExpandedBytesTotal: 1048 });
    expect(roomy.metadata.raw.printer_model).toBe('X1C');
    expect(roomy.metadata.warnings).toEqual([]);
    expect(await drain(roomy)).toBe(850);
  });

  it('an unreadable config (bad CRC) warns, gives no names and still opens the plates', async () => {
    const bad: BuildEntry = { ...cfg(config(plateXml('1', 'Base'))), central: { crc: 0x12345678 } };
    const o = await open([gcode('1'), bad]);
    expect(o.plates.map((p) => p.number)).toEqual([1]);
    expect(o.plates[0].displayName).toBeUndefined();
    expect(o.metadata.warnings).toHaveLength(1);
    expect(o.metadata.warnings[0].code).toBe('container-metadata-invalid');
    expect(o.metadata.warnings[0].message).toMatch(/^model_settings\.config unreadable: /);
  });

  it('a name lookup is linear: a hostile config of unclosed <plate opens finishes fast', async () => {
    const t = Date.now();
    const o = await open([gcode('1'), cfg('<plate '.repeat(40_000))]);
    expect(o.plates[0].displayName).toBeUndefined();
    expect(Date.now() - t).toBeLessThan(2000);
  });
});
