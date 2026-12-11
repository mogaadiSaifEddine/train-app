import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { dict } from '@/lib/i18n';

type LegalJson = {
  title: string;
  sections: { heading: string; paragraphs: string[] }[];
};

const legal = JSON.parse(readFileSync(resolve(process.cwd(), 'scripts/legal.json'), 'utf8')) as LegalJson;

test('the About page French legal text matches the extracted source, verbatim', () => {
  assert.equal(dict.fr['about.legal.heading'], legal.title);
  assert.equal(legal.sections.length, 4);
  legal.sections.forEach((section, i) => {
    const n = i + 1;
    assert.equal(dict.fr[`about.legal.s${n}.title`], section.heading, `heading ${n}`);
    assert.equal(section.paragraphs.length, 1, `paragraph count for section ${n}`);
    assert.equal(dict.fr[`about.legal.s${n}.body`], section.paragraphs[0], `body ${n}`);
  });
});
