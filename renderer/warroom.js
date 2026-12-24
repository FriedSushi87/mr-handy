(async function () {
  const aura = window.aura;
  const viewport = document.getElementById('viewport');
  const stage = document.getElementById('stage');
  const emptyStage = document.getElementById('empty-stage');
  const cardCount = document.getElementById('card-count');
  const selectBoard = document.getElementById('select-board');
  const btnNewBoard = document.getElementById('btn-new-board');
  const btnDelBoard = document.getElementById('btn-del-board');
  const toastEl = document.getElementById('wr-toast');

  // Inline modal elements (replaces unsupported Electron window.prompt/confirm)
  const dlg = document.getElementById('wr-dialog');
  const dlgForm = document.getElementById('wr-dialog-form');
  const dlgTitle = document.getElementById('dlg-title');
  const dlgDesc = document.getElementById('dlg-desc');
  const dlgInput = document.getElementById('dlg-input');
  const dlgOk = document.getElementById('dlg-ok');
  const dlgCancel = document.getElementById('dlg-cancel');

  let panX = 0;
  let panY = 0;
  let zoom = 1;
  let topZ = 10;
  let toastTimer = null;

  // Single delegated interaction state (zero per-card window listener leaks!)
  let activeDrag = null; // { mode: 'pan'|'move'|'resize', cardId?, el?, startX, startY, origX, origY, origW, origH, curX, curY }
  let editingCardId = null;
  let editingDraft = '';
  let latestCards = [];

  function showToast(msg) {
    if (!toastEl) return;
    toastEl.textContent = String(msg || '');
    toastEl.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 3200);
  }

  function openModal({ title, desc = '', defaultValue = null, okLabel = 'OK', danger = false }) {
    return new Promise((resolve) => {
      dlgTitle.textContent = title;
      dlgDesc.textContent = desc;
      dlgDesc.style.display = desc ? 'block' : 'none';
      const isPrompt = defaultValue !== null;
      dlgInput.style.display = isPrompt ? 'block' : 'none';
      dlgInput.value = isPrompt ? String(defaultValue) : '';
      dlgOk.textContent = okLabel;
      dlgOk.className = danger ? 'danger' : 'primary';

      let settled = false;
      const finish = (val) => {
        if (settled) return;
        settled = true;
        dlgForm.removeEventListener('submit', onSubmit);
        dlgCancel.removeEventListener('click', onCancel);
        dlg.removeEventListener('cancel', onCancel);
        if (dlg.open) dlg.close();
        resolve(val);
      };
      const onSubmit = (e) => {
        e.preventDefault();
        finish(isPrompt ? dlgInput.value.trim() : true);
      };
      const onCancel = () => finish(null);

      dlgForm.addEventListener('submit', onSubmit);
      dlgCancel.addEventListener('click', onCancel);
      dlg.addEventListener('cancel', onCancel);
      dlg.showModal();
      if (isPrompt) {
        dlgInput.focus();
        dlgInput.select();
      } else {
        dlgOk.focus();
      }
    });
  }

  function applyTransform() {
    stage.style.transform = `translate(${panX}px, ${panY}px) scale(${zoom})`;
  }

  function isSafeImageSrc(src) {
    const s = String(src || '').trim();
    return /^(data:image\/(png|jpeg|jpg|webp|gif);base64,|https?:\/\/|file:\/\/)/i.test(s);
  }

  // ==================== SINGLE DELEGATED CANVAS + CARD POINTER CONTROLLER ====================
  viewport.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;

    const resizeGrip = e.target.closest('.wr-resize');
    if (resizeGrip) {
      const cardEl = resizeGrip.closest('.wr-card');
      if (!cardEl) return;
      e.stopPropagation();
      cardEl.style.zIndex = String(++topZ);
      activeDrag = {
        mode: 'resize',
        cardId: cardEl.dataset.id,
        el: cardEl,
        startX: e.clientX,
        startY: e.clientY,
        origW: cardEl.offsetWidth,
        origH: cardEl.offsetHeight,
      };
      document.body.classList.add('interacting');
      return;
    }

    const cardHead = e.target.closest('.wr-card-head');
    if (cardHead && !e.target.closest('button')) {
      const cardEl = cardHead.closest('.wr-card');
      if (!cardEl) return;
      e.stopPropagation();
      cardEl.style.zIndex = String(++topZ);
      const curX = parseFloat(cardEl.style.left) || 0;
      const curY = parseFloat(cardEl.style.top) || 0;
      activeDrag = {
        mode: 'move',
        cardId: cardEl.dataset.id,
        el: cardEl,
        startX: e.clientX,
        startY: e.clientY,
        origX: curX,
        origY: curY,
        curX,
        curY,
      };
      document.body.classList.add('interacting');
      return;
    }

    const clickedCard = e.target.closest('.wr-card');
    if (clickedCard) {
      clickedCard.style.zIndex = String(++topZ);
      return;
    }

    // Pan empty canvas
    activeDrag = {
      mode: 'pan',
      startX: e.clientX - panX,
      startY: e.clientY - panY,
    };
    viewport.classList.add('panning');
    document.body.classList.add('interacting');
  });

  window.addEventListener('mousemove', (e) => {
    if (!activeDrag) return;
    if (activeDrag.mode === 'pan') {
      panX = e.clientX - activeDrag.startX;
      panY = e.clientY - activeDrag.startY;
      applyTransform();
    } else if (activeDrag.mode === 'move') {
      activeDrag.curX = activeDrag.origX + (e.clientX - activeDrag.startX) / zoom;
      activeDrag.curY = activeDrag.origY + (e.clientY - activeDrag.startY) / zoom;
      activeDrag.el.style.left = `${activeDrag.curX}px`;
      activeDrag.el.style.top = `${activeDrag.curY}px`;
    } else if (activeDrag.mode === 'resize') {
      const nw = Math.max(220, Math.min(1100, activeDrag.origW + (e.clientX - activeDrag.startX) / zoom));
      const nh = Math.max(140, Math.min(900, activeDrag.origH + (e.clientY - activeDrag.startY) / zoom));
      activeDrag.el.style.width = `${nw}px`;
      activeDrag.el.style.height = `${nh}px`;
    }
  });

  window.addEventListener('mouseup', () => {
    if (!activeDrag) return;
    const finished = activeDrag;
    activeDrag = null;
    viewport.classList.remove('panning');
    document.body.classList.remove('interacting');

    if (finished.mode === 'move' && finished.cardId) {
      void aura.warRoomMove(finished.cardId, Math.round(finished.curX), Math.round(finished.curY));
    } else if (finished.mode === 'resize' && finished.cardId) {
      void aura.warRoomResize(finished.cardId, finished.el.offsetWidth, finished.el.offsetHeight);
    }
  });

  // Zoom smoothly toward mouse cursor
  viewport.addEventListener(
    'wheel',
    (e) => {
      if (e.target.closest('.wr-card-body')) return;
      e.preventDefault();
      const rect = viewport.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const prevZoom = zoom;
      const nextZoom = Math.max(0.4, Math.min(2.0, +(zoom + (e.deltaY < 0 ? 0.1 : -0.1)).toFixed(2)));
      if (nextZoom === prevZoom) return;
      const ratio = nextZoom / prevZoom;
      panX = mx - (mx - panX) * ratio;
      panY = my - (my - panY) * ratio;
      zoom = nextZoom;
      applyTransform();
    },
    { passive: false }
  );

  // ==================== HEADER CONTROLS ====================
  document.getElementById('btn-zoom-in').addEventListener('click', () => {
    zoom = Math.min(2.0, +(zoom + 0.15).toFixed(2));
    applyTransform();
  });
  document.getElementById('btn-zoom-out').addEventListener('click', () => {
    zoom = Math.max(0.4, +(zoom - 0.15).toFixed(2));
    applyTransform();
  });
  document.getElementById('btn-reset-view').addEventListener('click', () => {
    panX = 0;
    panY = 0;
    zoom = 1;
    applyTransform();
  });

  document.getElementById('btn-clear-board').addEventListener('click', async () => {
    if (!latestCards.length) return;
    // Capture intended board ID BEFORE awaiting confirmation so a background board switch never clears the wrong board!
    const targetBoardId = selectBoard.value;
    const ok = await openModal({
      title: 'Clear All Cards?',
      desc: `Remove all ${latestCards.length} cards from this Workshop project board?`,
      okLabel: 'Clear Cards',
      danger: true,
    });
    if (ok) {
      editingCardId = null;
      const cleared = await aura.warRoomClear(targetBoardId);
      showToast(cleared ? 'Cleared board cards.' : 'Board changed or no longer exists.');
    }
  });

  document.getElementById('btn-add-note').addEventListener('click', async () => {
    const title = await openModal({
      title: 'New Sticky Note',
      desc: 'Enter a title for this Workshop note card:',
      defaultValue: 'Quick Note',
      okLabel: 'Add Note',
    });
    if (title) {
      try {
        await aura.warRoomPin({
          kind: 'note',
          title,
          content: 'Click ✎ to edit this note…',
        });
      } catch (err) {
        showToast(String(err?.message || err || 'Could not add note (board full).'));
      }
    }
  });

  document.getElementById('btn-open-builds').addEventListener('click', () => {
    void aura.warRoomOpenBuilds();
  });

  document.getElementById('btn-export-board').addEventListener('click', async () => {
    const res = await aura.warRoomExport();
    if (res && res.ok && res.path) {
      showToast(`Exported HTML to ${res.path}`);
    } else {
      showToast('Export failed.');
    }
  });

  selectBoard.addEventListener('change', () => {
    editingCardId = null;
    void aura.warRoomSwitchBoard(selectBoard.value);
  });

  btnNewBoard.addEventListener('click', async () => {
    const name = await openModal({
      title: 'New Workshop Project Board',
      desc: 'Name your new project board:',
      defaultValue: 'New Project',
      okLabel: 'Create Board',
    });
    if (name) {
      editingCardId = null;
      try {
        await aura.warRoomCreateBoard(name);
        showToast(`Created board "${name}"`);
      } catch (err) {
        showToast(String(err?.message || err || 'Board limit reached (max 25).'));
      }
    }
  });

  btnDelBoard.addEventListener('click', async () => {
    const targetBoardId = selectBoard.value;
    const opt = selectBoard.options[selectBoard.selectedIndex];
    const label = opt ? opt.textContent : 'this board';
    const ok = await openModal({
      title: 'Delete Project Board?',
      desc: `Delete "${label}" and its pinned cards?`,
      okLabel: 'Delete Board',
      danger: true,
    });
    if (ok) {
      editingCardId = null;
      await aura.warRoomDeleteBoard(targetBoardId);
      showToast('Deleted project board.');
    }
  });

  // ==================== RENDERING ====================
  function renderBoardSelector(state) {
    if (!state || !Array.isArray(state.boards)) return;
    selectBoard.innerHTML = '';
    for (const b of state.boards) {
      const opt = document.createElement('option');
      opt.value = b.id;
      opt.textContent = `${b.name} (${b.count})`;
      if (b.id === state.activeBoardId) opt.selected = true;
      selectBoard.appendChild(opt);
    }
    btnDelBoard.disabled = state.boards.length <= 1;
  }

  function openInlineEditor(card, body) {
    editingCardId = card.id;
    editingDraft = card.content || '';
    body.innerHTML = '';
    body.classList.remove('is-frame');

    const ta = document.createElement('textarea');
    ta.className = 'wr-note-edit';
    ta.value = editingDraft;
    ta.addEventListener('input', () => {
      editingDraft = ta.value;
    });

    const save = async () => {
      const val = ta.value;
      editingCardId = null;
      editingDraft = '';
      await aura.warRoomUpdateCard(card.id, val);
    };
    const cancel = () => {
      editingCardId = null;
      editingDraft = '';
      renderCards(latestCards);
    };

    ta.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        void save();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        cancel();
      }
    });

    const actions = document.createElement('div');
    actions.className = 'wr-note-actions';
    const saveBtn = document.createElement('button');
    saveBtn.className = 'primary';
    saveBtn.textContent = 'Save';
    saveBtn.addEventListener('click', () => void save());

    const cancelBtn = document.createElement('button');
    cancelBtn.textContent = 'Cancel';
    cancelBtn.addEventListener('click', cancel);

    const hint = document.createElement('span');
    hint.className = 'wr-note-hint';
    hint.textContent = 'Ctrl+Enter to save • Esc to cancel';

    actions.appendChild(saveBtn);
    actions.appendChild(cancelBtn);
    actions.appendChild(hint);
    body.appendChild(ta);
    body.appendChild(actions);
    ta.focus();
  }

  function renderCards(cards) {
    const list = Array.isArray(cards) ? cards : [];
    latestCards = list;
    cardCount.textContent = `${list.length} pinned`;
    emptyStage.style.display = list.length ? 'none' : 'flex';
    stage.innerHTML = '';

    for (const c of list) {
      const el = document.createElement('div');
      el.className = 'wr-card';
      el.dataset.id = c.id;
      el.style.left = `${c.x}px`;
      el.style.top = `${c.y}px`;
      el.style.width = `${c.w || 340}px`;
      if (c.h) el.style.height = `${c.h}px`;

      const head = document.createElement('div');
      head.className = 'wr-card-head';

      const title = document.createElement('div');
      title.className = 'wr-card-title';
      title.textContent = c.title || 'Card';

      const headBtns = document.createElement('div');
      headBtns.style.display = 'flex';
      headBtns.style.gap = '4px';

      const body = document.createElement('div');
      body.className = 'wr-card-body';

      if (c.kind === 'note') {
        const editBtn = document.createElement('button');
        editBtn.className = 'wr-card-del';
        editBtn.textContent = '✎';
        editBtn.title = 'Edit note inline';
        editBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          if (editingCardId === c.id) return;
          openInlineEditor(c, body);
        });
        headBtns.appendChild(editBtn);
      }

      const del = document.createElement('button');
      del.className = 'wr-card-del';
      del.textContent = '✕';
      del.title = 'Remove card';
      del.addEventListener('click', (e) => {
        e.stopPropagation();
        if (editingCardId === c.id) editingCardId = null;
        void aura.warRoomRemove(c.id);
      });

      headBtns.appendChild(del);
      head.appendChild(title);
      head.appendChild(headBtns);

      if (c.kind === 'note' && editingCardId === c.id) {
        openInlineEditor({ ...c, content: editingDraft }, body);
      } else if (c.kind === 'image') {
        if (isSafeImageSrc(c.content)) {
          const img = document.createElement('img');
          img.src = c.content;
          body.appendChild(img);
        } else {
          body.textContent = 'Blocked unsafe image source.';
        }
      } else if (c.kind === 'widget') {
        body.classList.add('is-frame');
        const iframe = document.createElement('iframe');
        iframe.setAttribute('sandbox', 'allow-scripts');
        iframe.srcdoc = c.content || '';
        body.appendChild(iframe);
      } else if (c.kind === 'html') {
        // Render AI/external HTML inside a fully script-blocked sandboxed iframe (zero XSS!)
        body.classList.add('is-frame');
        const iframe = document.createElement('iframe');
        iframe.setAttribute('sandbox', '');
        iframe.srcdoc =
          '<!doctype html><html><head><meta charset="utf-8"><style>' +
          'body{margin:0;padding:10px 12px;background:#0b1120;color:#dbeafe;font-family:"Segoe UI",system-ui,sans-serif;font-size:12.5px;line-height:1.48;word-break:break-word;}' +
          'pre{background:#020617;padding:8px;border-radius:7px;overflow-x:auto;font-size:11.5px;}' +
          'table{width:100%;border-collapse:collapse;font-size:11.5px;}th,td{border:1px solid rgba(255,255,255,0.14);padding:4px 6px;text-align:left;}' +
          'a{color:#38bdf8;}</style></head><body>' +
          String(c.content || '') +
          '</body></html>';
        body.appendChild(iframe);
      } else {
        body.textContent = c.content || '';
      }

      const resizeGrip = document.createElement('div');
      resizeGrip.className = 'wr-resize';
      resizeGrip.textContent = '◢';
      resizeGrip.title = 'Drag to resize card';

      el.appendChild(head);
      el.appendChild(body);
      el.appendChild(resizeGrip);
      stage.appendChild(el);
    }
  }

  function applyState(state) {
    if (!state) return;
    if (Array.isArray(state)) {
      renderCards(state);
      return;
    }
    renderBoardSelector(state);
    renderCards(state.cards || []);
  }

  aura.onWarRoomUpdated((state) => applyState(state));
  applyState(await aura.warRoomGetState());
})();
