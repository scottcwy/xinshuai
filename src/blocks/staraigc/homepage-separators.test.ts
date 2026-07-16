import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const readSource = (file: string) =>
  readFileSync(new URL(file, import.meta.url), 'utf8');

describe('homepage section separators', () => {
  it('does not render standalone horizontal divider lines', () => {
    const navigation = readSource('./navigation-hero.tsx');
    const marquee = readSource('./ecosystem-marquee.tsx');
    const companySections = readSource('./company-sections.tsx');
    const faqStyles = readSource('../../styles/globals.css');
    const conversion = readSource('./conversion.tsx');

    assert.doesNotMatch(navigation, /<header className="[^"]*\bborder-b\b/);
    assert.doesNotMatch(
      navigation,
      /id="staraigc-mobile-navigation"[\s\S]*?className="[^"]*\bborder-t\b/
    );
    assert.doesNotMatch(
      navigation,
      /className=\{`[^`]*\bborder-b\b[^`]*\$\{linkClassName/
    );
    assert.doesNotMatch(marquee, /\bborder-y\b/);
    assert.doesNotMatch(companySections, /\b(?:border-y|border-b|divide-y)\b/);
    assert.doesNotMatch(
      faqStyles,
      /\.staraigc-faq-section\s*\{[^}]*border-top:/s
    );
    assert.doesNotMatch(
      conversion,
      /<(?:footer|div) className="[^"]*\bborder-t\b/
    );
  });
});
