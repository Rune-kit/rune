import { button } from './components/button.js';
import { card } from './components/card.js';
import { footer } from './components/footer.js';
import { header } from './components/header.js';

export function renderPage(content) {
  return [
    '<body style="background:#ffffff;color:#1a1a1a">',
    header(content.title),
    ...content.cards.map((c) => card(c.title, c.body)),
    button(content.cta),
    footer(content.footer),
    '</body>',
  ].join('\n');
}
