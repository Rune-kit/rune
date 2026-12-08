export function header(title, t) {
  return `<header style="background:${t.background};border-bottom:1px solid ${t.border}"><h1 style="color:${t.text}">${title}</h1></header>`;
}
