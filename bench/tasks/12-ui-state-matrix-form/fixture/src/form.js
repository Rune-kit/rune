export function renderForm(state = {}) {
  const email = state.values?.email || '';
  return `<form><input name="email" value="${email}" /><button type="submit">Join</button></form>`;
}
