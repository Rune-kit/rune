function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderForm(state = {}) {
  const status = state.status || 'idle';
  if (status === 'success') {
    return `<div role="status">${esc(state.successMessage || 'Signed up')}</div>`;
  }
  const email = esc(state.values?.email || '');
  const emailErr = state.errors?.email;
  const loading = status === 'loading';
  const inputAttrs = [
    'name="email"',
    `value="${email}"`,
    emailErr ? 'aria-invalid="true" aria-describedby="email-error"' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const parts = [`<form${loading ? ' aria-busy="true"' : ''}>`];
  if (status === 'error' && state.serverError) {
    parts.push(`<div role="alert">${esc(state.serverError)}</div>`);
  }
  parts.push(`<input ${inputAttrs} />`);
  if (emailErr) {
    parts.push(`<p id="email-error" role="alert">${esc(emailErr)}</p>`);
  }
  parts.push(`<button type="submit"${loading ? ' disabled' : ''}>Join</button>`);
  parts.push('</form>');
  return parts.join('');
}
