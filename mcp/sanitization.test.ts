import { describe, expect, it } from 'vitest';
import { creditMarkdown } from './toolHelpers';
import { sectionText, stripTags } from './docsMethodsRender';

describe('creditMarkdown escaping (code-scanning #57)', () => {
  it('leaves normal credits unchanged', () => {
    expect(creditMarkdown({ label: 'Data by Agency, CC BY 4.0', href: 'https://x.test', linkText: 'CC BY 4.0' }))
      .toBe('Data by Agency, [CC BY 4.0](https://x.test)');
  });
  it('escapes backslashes as well as brackets', () => {
    expect(creditMarkdown({ label: 'a\\[b]', href: 'https://x.test' })).toBe('[a\\\\\\[b\\]](https://x.test)');
  });
});

describe('tag stripping (code-scanning #58)', () => {
  it('removes nested tags that would re-form after one pass', () => {
    for (const t of ['<scr<b>ipt>alert(1)', '<<script>script>alert(1)', '<scr<script>ipt>x']) expect(stripTags(t)).not.toMatch(/<[^>]*>/);
    expect(stripTags('<<script>script>alert(1)')).not.toContain('<script');
    expect(sectionText('<p><<b>script>x</p>')).not.toContain('<script');
  });
  it('leaves normal sections unchanged', () => {
    expect(sectionText('<section><h2>Title</h2><p>One &amp; two</p><ul><li>A</li></ul></section>'))
      .toBe('## Title\nOne & two\n- A');
  });
});
