export function card(title, body, t) {
  return `<div style="background:${t.surface};border:1px solid ${t.border}"><h2 style="color:${t.text}">${title}</h2><p style="color:${t.muted}">${body}</p></div>`;
}
