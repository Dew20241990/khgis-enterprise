import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { toXlsx } from './xlsx';

const sheet = async (rows: (string | number)[][], rtl = false) => {
  const blob = await toXlsx('Report', rows, rtl);
  const buffer = await new Promise<ArrayBuffer>((res) => { const r = new FileReader(); r.onload = () => res(r.result as ArrayBuffer); r.readAsArrayBuffer(blob); });
  return strFromU8(unzipSync(new Uint8Array(buffer))['xl/worksheets/sheet1.xml']);
};
describe('Excel export', () => {
  it('keeps numbers as numbers and never turns text into a formula', async () => {
    const x = await sheet([['=1+1', 5.35]]);
    expect(x).toContain('t="inlineStr"'); expect(x).toContain('=1+1'); expect(x).not.toContain('<f>'); expect(x).toContain('<v>5.35</v>');
  });
  it('escapes markup and opens right-to-left in Arabic', async () => {
    const x = await sheet([['<a> & "b"']], true);
    expect(x).toContain('&lt;a&gt; &amp; &quot;b&quot;'); expect(x).toContain('rightToLeft="1"');
  });
});
