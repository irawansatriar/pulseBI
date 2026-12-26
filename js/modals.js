const openers = new WeakMap();
const focusable = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]';

export function openModal(id) {
  const modal = document.getElementById(id);
  openers.set(modal, document.activeElement);
  modal.classList.remove('hidden');
  const initial = modal.querySelector('input:not([type="checkbox"]), textarea, select') || modal.querySelector('button');
  initial?.focus();
}

export function closeModal(id) {
  const modal = document.getElementById(id);
  modal.classList.add('hidden');
  openers.get(modal)?.focus();
}

export function initModalKeyboard() {
  document.addEventListener('keydown', event => {
    const modal = [...document.querySelectorAll('.modal:not(.hidden)')].at(-1);
    if (!modal) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeModal(modal.id);
    }
    if (event.key !== 'Tab') return;
    const controls = [...modal.querySelectorAll(focusable)].filter(el => el.getClientRects().length);
    const first = controls[0];
    const last = controls.at(-1);
    if (!controls.length) return;
    if (event.shiftKey && (document.activeElement === first || !modal.contains(document.activeElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !modal.contains(document.activeElement))) {
      event.preventDefault();
      first.focus();
    }
  });
}
