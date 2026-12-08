export function button(label, t) {
  return `<button style="background:${t.primary};color:${t.onPrimary};border:1px solid ${t.primary}">${label}</button>`;
}
