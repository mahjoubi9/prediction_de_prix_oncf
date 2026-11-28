/**
 * Synchronise aria-invalid, aria-describedby (via data-error) et une polite live-region
 * avec la pseudo-classe :user-invalid (plus fallback WeakMap pour anciens navigateurs).
 */

type FormControl = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

function isFormControl(target: EventTarget | null): target is FormControl {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLSelectElement ||
    target instanceof HTMLTextAreaElement
  );
}

function linkError(el: FormControl, shown: boolean): void {
  const errorId = el.dataset.error;
  if (!errorId) return;
  const ids = (el.getAttribute('aria-describedby') ?? '')
    .split(/\s+/)
    .filter((id) => id.length > 0 && id !== errorId);
  if (shown) ids.push(errorId);
  if (ids.length > 0) {
    el.setAttribute('aria-describedby', ids.join(' '));
  } else {
    el.removeAttribute('aria-describedby');
  }
}

function spokenText(node: Element): string {
  const copy = node.cloneNode(true) as Element;
  copy.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove());
  copy.querySelectorAll('[role="img"][aria-label]').forEach((n) => {
    const label = n.getAttribute('aria-label') ?? '';
    n.replaceWith(`${label}: `);
  });
  return (copy.textContent ?? '').replace(/\s+/g, ' ').trim();
}

export function initFormValidation(form: HTMLFormElement): void {
  const announcer = document.createElement('div');
  announcer.setAttribute('aria-live', 'polite');
  announcer.classList.add('visually-hidden');
  document.body.append(announcer);

  let announceTimer: number | undefined;
  let announcedField: FormControl | undefined;

  const flagged = new WeakSet<FormControl>();
  const announced = new WeakSet<FormControl>();
  const dirtyState = new WeakMap<FormControl, { hasInteracted: boolean; hasBlurred: boolean }>();
  const supportsUserInvalid = typeof CSS !== 'undefined' && CSS.supports('selector(:user-invalid)');

  const announceError = (el: FormControl): void => {
    const errorId = el.dataset.error;
    if (!errorId) return;
    const errorEl = document.getElementById(errorId);
    if (!errorEl) return;
    const label = el.labels?.[0] ? `${spokenText(el.labels[0])}: ` : '';
    window.clearTimeout(announceTimer);
    announcer.textContent = '';
    announcedField = el;
    announceTimer = window.setTimeout(() => {
      announcer.textContent = label + spokenText(errorEl);
    }, 500);
  };

  const syncAria = (el: FormControl, shouldAnnounce = false): void => {
    const isInvalid = supportsUserInvalid
      ? el.matches(':user-invalid')
      : el.classList.contains('user-invalid-fallback');

    if (isInvalid) {
      if (shouldAnnounce && !announced.has(el)) {
        announceError(el);
        announced.add(el);
      }
      el.setAttribute('aria-invalid', 'true');
      linkError(el, true);
      flagged.add(el);
    } else if (flagged.has(el) || el.getAttribute('aria-invalid') !== 'true') {
      el.setAttribute('aria-invalid', 'false');
      linkError(el, false);
      flagged.delete(el);
      announced.delete(el);
      if (announcedField === el) {
        window.clearTimeout(announceTimer);
        announcer.textContent = '';
      }
    }
  };

  const updateFallbackState = (el: FormControl): void => {
    const valid = el.validity.valid;
    el.classList.toggle('user-invalid-fallback', !valid);
    el.classList.toggle('user-valid-fallback', valid);
  };

  form.querySelectorAll<FormControl>('input, select, textarea').forEach((el) => {
    syncAria(el);
  });

  form.addEventListener(
    'blur',
    (e) => {
      if (!isFormControl(e.target)) return;
      if (!supportsUserInvalid) {
        const st = dirtyState.get(e.target) ?? { hasInteracted: false, hasBlurred: false };
        st.hasBlurred = true;
        dirtyState.set(e.target, st);
        if (st.hasInteracted) updateFallbackState(e.target);
      }
      syncAria(e.target, true);
    },
    true,
  );

  form.addEventListener('input', (e) => {
    if (!isFormControl(e.target)) return;
    if (!supportsUserInvalid) {
      const st = dirtyState.get(e.target) ?? { hasInteracted: false, hasBlurred: false };
      st.hasInteracted = true;
      dirtyState.set(e.target, st);
      if (st.hasBlurred) updateFallbackState(e.target);
    }
    if (e.target.hasAttribute('aria-invalid')) {
      syncAria(e.target, false);
    }
  });

  form.addEventListener(
    'change',
    (e) => {
      if (!isFormControl(e.target)) return;
      if (!supportsUserInvalid) {
        const st = dirtyState.get(e.target) ?? { hasInteracted: false, hasBlurred: false };
        st.hasInteracted = true;
        st.hasBlurred = true;
        dirtyState.set(e.target, st);
        updateFallbackState(e.target);
      }
      syncAria(e.target, true);
    },
    true,
  );

  form.addEventListener(
    'invalid',
    (e) => {
      if (!isFormControl(e.target)) return;
      if (!supportsUserInvalid) {
        dirtyState.set(e.target, { hasInteracted: true, hasBlurred: true });
        updateFallbackState(e.target);
      }
      announced.add(e.target);
      syncAria(e.target, false);
    },
    true,
  );
}
