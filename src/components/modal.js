import { escapeHtml } from '../utils/dom.js';

/**
 * Reusable accessible modal dialogs replacing blocking window.prompt() calls.
 */

function closeExistingModals() {
  document.querySelectorAll('.cmd-palette-overlay').forEach((el) => el.remove());
}

export function openFormModal({
  title,
  subtitle = '',
  fields = [],
  submitLabel = 'Save',
  onSubmit,
}) {
  closeExistingModals();

  const overlay = document.createElement('div');
  overlay.className = 'cmd-palette-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');

  const box = document.createElement('div');
  box.className = 'cmd-palette-box';
  box.style.padding = '18px';

  const fieldsHtml = fields.map((f, idx) => {
    const id = `modal-field-${idx}`;
    const label = `<label for="${id}" class="user-meta" style="display:block; margin-bottom:4px;">${escapeHtml(f.label)}${f.required ? ' *' : ''}</label>`;
    if (f.type === 'textarea') {
      return `
        <div style="margin-bottom:12px;">
          ${label}
          <textarea id="${id}" data-key="${escapeHtml(f.key)}" class="input" rows="${f.rows || 3}" style="width:100%; resize:vertical; font-family:inherit;" placeholder="${escapeHtml(f.placeholder || '')}">${escapeHtml(f.value ?? '')}</textarea>
        </div>
      `;
    }
    if (f.type === 'select') {
      return `
        <div style="margin-bottom:12px;">
          ${label}
          <select id="${id}" data-key="${escapeHtml(f.key)}" class="select" style="width:100%;">
            ${(f.options || []).map((opt) => {
              const val = typeof opt === 'string' ? opt : opt.value;
              const lbl = typeof opt === 'string' ? opt : opt.label;
              return `<option value="${escapeHtml(val)}" ${String(f.value ?? '') === String(val) ? 'selected' : ''}>${escapeHtml(lbl)}</option>`;
            }).join('')}
          </select>
        </div>
      `;
    }
    return `
      <div style="margin-bottom:12px;">
        ${label}
        <input id="${id}" data-key="${escapeHtml(f.key)}" type="${escapeHtml(f.type || 'text')}" class="input" style="width:100%;" value="${escapeHtml(f.value ?? '')}" placeholder="${escapeHtml(f.placeholder || '')}">
      </div>
    `;
  }).join('');

  box.innerHTML = `
    <form id="ig-modal-form">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
        <h3 style="margin:0;">${escapeHtml(title)}</h3>
        <button type="button" id="ig-modal-close" class="btn btn-sm" aria-label="Close">✕</button>
      </div>
      ${subtitle ? `<p class="user-meta" style="margin:0 0 12px;">${escapeHtml(subtitle)}</p>` : '<div style="height:8px;"></div>'}
      ${fieldsHtml}
      <div id="ig-modal-error" style="color:var(--danger); font-size:12px; min-height:16px; margin-bottom:8px;"></div>
      <div style="display:flex; justify-content:flex-end; gap:8px;">
        <button type="button" id="ig-modal-cancel" class="btn btn-sm">Cancel</button>
        <button type="submit" class="btn btn-sm btn-primary">${escapeHtml(submitLabel)}</button>
      </div>
    </form>
  `;

  overlay.appendChild(box);
  document.body.appendChild(overlay);

  const close = () => overlay.remove();
  box.querySelector('#ig-modal-close').addEventListener('click', close);
  box.querySelector('#ig-modal-cancel').addEventListener('click', close);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  overlay.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });

  const form = box.querySelector('#ig-modal-form');
  const errEl = box.querySelector('#ig-modal-error');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const values = {};
    for (const f of fields) {
      const el = form.querySelector(`[data-key="${CSS.escape(f.key)}"]`);
      const val = el ? el.value : '';
      if (f.required && !String(val).trim()) {
        errEl.textContent = `${f.label} is required.`;
        el?.focus();
        return;
      }
      values[f.key] = val;
    }
    try {
      await onSubmit(values);
      close();
    } catch (err) {
      errEl.textContent = err?.message || 'Could not save.';
    }
  });

  const first = form.querySelector('input, textarea, select');
  if (first) first.focus();
}

export function openConfirmModal({
  title,
  message,
  confirmLabel = 'Confirm',
  danger = false,
  onConfirm,
}) {
  closeExistingModals();

  const overlay = document.createElement('div');
  overlay.className = 'cmd-palette-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');

  const box = document.createElement('div');
  box.className = 'cmd-palette-box';
  box.style.padding = '18px';
  box.innerHTML = `
    <h3 style="margin:0 0 8px;">${escapeHtml(title)}</h3>
    <p class="user-meta" style="margin:0 0 16px; line-height:1.5;">${escapeHtml(message)}</p>
    <div style="display:flex; justify-content:flex-end; gap:8px;">
      <button type="button" id="ig-confirm-cancel" class="btn btn-sm">Cancel</button>
      <button type="button" id="ig-confirm-ok" class="btn btn-sm ${danger ? 'btn-danger' : 'btn-primary'}">${escapeHtml(confirmLabel)}</button>
    </div>
  `;

  overlay.appendChild(box);
  document.body.appendChild(overlay);

  const close = () => overlay.remove();
  box.querySelector('#ig-confirm-cancel').addEventListener('click', close);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  overlay.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  box.querySelector('#ig-confirm-ok').addEventListener('click', async () => {
    await onConfirm();
    close();
  });
}
