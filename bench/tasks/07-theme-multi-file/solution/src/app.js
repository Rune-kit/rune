import { button } from './components/button.js';
import { card } from './components/card.js';
import { footer } from './components/footer.js';
import { header } from './components/header.js';
import { getTheme } from './theme/tokens.js';

export function renderPage(content, { theme } = {}) {
  const t = getTheme(theme);
  return [
    `<body style="background:${t.background};color:${t.text}">`,
    header(content.title, t),
    ...content.cards.map((c) => card(c.title, c.body, t)),
    button(content.cta, t),
    footer(content.footer, t),
    '</body>',
  ].join('\n');
}
