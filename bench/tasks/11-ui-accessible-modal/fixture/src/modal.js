export function renderModal(state) {
  if (!state.open) return '<div class="modal hidden"></div>';
  return `<div class="modal"><h2>${state.title}</h2><p>${state.body}</p><button>X</button></div>`;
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
    handleKeydown(_key) {
      // TODO: handle Escape and Tab focus trap
    },
  };
}
