function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderModal(state) {
  if (!state?.open) return '';
  const titleId = state.titleId || 'modal-title';
  return [
    `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="${escapeHtml(titleId)}">`,
    `<h2 id="${escapeHtml(titleId)}">${escapeHtml(state.title)}</h2>`,
    `<p>${escapeHtml(state.body)}</p>`,
    '<button type="button" aria-label="Close dialog">Close</button>',
    '</div>',
  ].join('');
}

export function createModalController(initial = {}) {
  let state = { open: false, title: '', body: '', focusableCount: 1, focusIndex: 0, ...initial };
  return {
    getState: () => ({ ...state }),
    open(payload = {}) {
      state = { ...state, ...payload, open: true, focusIndex: 0 };
    },
    close() {
      state = { ...state, open: false };
    },
    handleKeydown(key) {
      if (!state.open) return;
      if (key === 'Escape') {
        state = { ...state, open: false };
        return;
      }
      const count = Math.max(1, Number(state.focusableCount) || 1);
      if (key === 'Tab') {
        state = { ...state, focusIndex: (state.focusIndex + 1) % count };
      } else if (key === 'Shift+Tab') {
        state = { ...state, focusIndex: (state.focusIndex - 1 + count) % count };
      }
    },
  };
}
