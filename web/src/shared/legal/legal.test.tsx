import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen, within } from '@testing-library/react';
import { expect, test } from 'vitest';
import { legalRoute, LegalPage } from './Legal';
import { Markdown } from './markdown';
import { inForce } from './versions';

const VERSIONS = [{ version: '1.1', effectiveDate: '2027-03-01' }, { version: '1.0', effectiveDate: '2027-01-10' }];

test('the version in force is the latest whose date has come', () => {
  expect(inForce(VERSIONS, '2027-02-28').version).toBe('1.0');
  expect(inForce(VERSIONS, '2027-03-01').version).toBe('1.1');
});

test('each website’s Privacy route is its own policy, and a route may name a version', () => {
  expect(legalRoute('#/privacy', 'coach')).toEqual({ document: 'privacy-coach', version: undefined });
  expect(legalRoute('#/privacy', 'family')).toEqual({ document: 'privacy-family', version: undefined });
  expect(legalRoute('#/terms/0.1-draft', 'family')).toEqual({ document: 'terms', version: '0.1-draft' });
  for (const other of ['#/today', '#/termsx', '#/terms/a/b', '#/privacy/']) expect(legalRoute(other, 'coach')).toBeNull();
});

test('a version that was never published says so and links to the current one', () => {
  render(<LegalPage side="coach" document="terms" version="9.9" />);
  expect(screen.getByRole('status')).toHaveTextContent('There’s no such version');
  expect(screen.getByRole('link', { name: 'Read the current version' })).toHaveAttribute('href', '#/terms');
});

test('the text’s lists, tables, bold and line breaks come out as they are written', () => {
  render(<Markdown text={'## Two\n\n1. One **bold\n   words** here:\n   - inner a\n   - inner b\n\n   After the list.\n2. Next\n\n| Who | What |\n|---|---|\n| A `[BLANK]` | B |\n\nLine\\\nbreak'} />);
  const [outer, inner] = screen.getAllByRole('list');
  expect(outer!.tagName).toBe('OL');
  expect(outer!.children).toHaveLength(2);
  expect(within(inner!).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['inner a', 'inner b']);
  expect(outer!.children[0]).toHaveTextContent('One bold words here:');
  expect(outer!.children[0]).toHaveTextContent('After the list.');
  expect(screen.getByRole('cell', { name: 'A [BLANK]' })).toBeInTheDocument();
  expect(document.querySelector('br')).toBeInTheDocument();
});

const PUBLISHED = join(process.cwd(), '../docs/legal/published');
const files = readdirSync(PUBLISHED, { withFileTypes: true }).filter((entry) => entry.isDirectory())
  .flatMap(({ name: folder }) => readdirSync(join(PUBLISHED, folder)).map((name) => join(folder, name)));

test.each(files)('%s uses only what the page can show, and none of its words are lost', (file) => {
  const text = readFileSync(join(PUBLISHED, file), 'utf8');
  const { container } = render(<Markdown text={text} />);
  const shown = container.textContent!;
  expect(shown).not.toMatch(/\*\*|`|\]\(|^#|\\/);
  const words = (from: string) => from.replace(/^\s*(#+|>|-|\d+\.)\s/gm, ' ').replace(/^\|[-|]+\|$/gm, '').replace(/[*`|\\>\s]|---+/g, '');
  expect(words(shown)).toBe(words(text));
});
