(async function () {
  const aura = window.aura;
  const viewport = document.getElementById('viewport');
  const stage = document.getElementById('stage');
  const emptyStage = document.getElementById('empty-stage');
  const cardCount = document.getElementById('card-count');
  const selectBoard = document.getElementById('select-board');
  const btnNewBoard = document.getElementById('btn-new-board');
  const btnDelBoard = document.getElementById('btn-del-board');

  let panX = 0;
  let panY = 0;
  let zoom = 1;
  let panning = false;
  let startX = 0;
  let startY = 0;

  function applyTransform() {
    stage.style.transform = `translate(${panX}px, ${panY}px) scale(${zoom})`;
  }

  viewport.addEventListener('mousedown', (e) => {
    if (e.target.closest('.wr-card')) return;
    panning = true;
    startX = e.clientX - panX;
    startY = e.clientY - panY;
    viewport.classList.add('panning');
  });

  window.addEventListener('mousemove', (e) => {
    if (!panning) return;
    panX = e.clientX - startX;
    panY = e.clientY - startY;
    applyTransform();
  });

  window.addEventListener('mouseup', () => {
    panning = false;
    viewport.classList.remove('panning');
  });

  viewport.addEventListener('wheel', (e) => {
    if (e.target.closest('.wr-card-body')) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.1 : -0.1;
    zoom = Math.max(0.4, Math.min(2.0, zoom + delta));
    applyTransform();
  }, { passive: false });

  document.getElementById('btn-zoom-in').addEventListener('click', () => {
    zoom = Math.min(2.0, zoom + 0.15);
    applyTransform();
  });
  document.getElementById('btn-zoom-out').addEventListener('click', () => {
    zoom = Math.max(0.4, zoom - 0.15);
    applyTransform();
  });
  document.getElementById('btn-reset-view').addEventListener('click', () => {
    panX = 0;
    panY = 0;
    zoom = 1;
    applyTransform();
  });
  document.getElementById('btn-clear-board').addEventListener('click', () => {
    void aura.warRoomClear();
  });
  document.getElementById('btn-add-note').addEventListener('click', () => {
    const title = window.prompt('Note title:', 'Quick Note');
    if (title && title.trim()) {
      void aura.warRoomPin({
        kind: 'note',
        title: title.trim(),
        content: 'Click ✎ to edit this note…',
      });
    }
  });
  document.getElementById('btn-open-builds').addEventListener('click', () => {
    void aura.warRoomOpenBuilds();
  });
  document.getElementById('btn-export-board').addEventListener('click', () => {
    void aura.warRoomExport();
  });

  selectBoard.addEventListener('change', () => {
    void aura.warRoomSwitchBoard(selectBoard.value);
  });

  btnNewBoard.addEventListener('click', () => {
    const name = window.prompt('Name for new Workshop project board:', 'New Project');
    if (name && name.trim()) {
      void aura.warRoomCreateBoard(name.trim());
    }
  });

  btnDelBoard.addEventListener('click', () => {
    void aura.warRoomDeleteBoard(selectBoard.value);
  });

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
  }

  function renderCards(cards) {
    const list = Array.isArray(cards) ? cards : [];
    cardCount.textContent = `${list.length} pinned`;
    emptyStage.style.display = list.length ? 'none' : 'flex';
    stage.innerHTML = '';

    for (const c of list) {
      const el = document.createElement('div');
      el.className = 'wr-card';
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

      let editingNote = false;
      if (c.kind === 'note') {
        const editBtn = document.createElement('button');
        editBtn.className = 'wr-card-del';
        editBtn.textContent = '✎';
        editBtn.title = 'Edit note inline';
        editBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          if (editingNote) return;
          editingNote = true;
          body.innerHTML = '';
          const ta = document.createElement('textarea');
          ta.className = 'wr-note-edit';
          ta.value = c.content || '';
          const saveBtn = document.createElement('button');
          saveBtn.textContent = 'Save';
          saveBtn.style.marginTop = '6px';
          saveBtn.addEventListener('click', () => {
            void aura.warRoomUpdateCard(c.id, ta.value);
          });
          body.appendChild(ta);
          body.appendChild(saveBtn);
          ta.focus();
        });
        headBtns.appendChild(editBtn);
      }

      const del = document.createElement('button');
      del.className = 'wr-card-del';
      del.textContent = '✕';
      del.title = 'Remove card';
      del.addEventListener('click', (e) => {
        e.stopPropagation();
        void aura.warRoomRemove(c.id);
      });

      headBtns.appendChild(del);
      head.appendChild(title);
      head.appendChild(headBtns);

      // Drag card freely on canvas
      let dragging = false;
      let dragOffX = 0;
      let dragOffY = 0;
      let curX = c.x;
      let curY = c.y;

      head.addEventListener('mousedown', (e) => {
        if (e.target.closest('button')) return;
        e.stopPropagation();
        dragging = true;
        dragOffX = e.clientX / zoom - curX;
        dragOffY = e.clientY / zoom - curY;
      });
      window.addEventListener('mousemove', (e) => {
        if (!dragging) return;
        curX = e.clientX / zoom - dragOffX;
        curY = e.clientY / zoom - dragOffY;
        el.style.left = `${curX}px`;
        el.style.top = `${curY}px`;
      });
      window.addEventListener('mouseup', () => {
        if (!dragging) return;
        dragging = false;
        void aura.warRoomMove(c.id, curX, curY);
      });

      const body = document.createElement('div');
      body.className = 'wr-card-body';

      if (c.kind === 'image') {
        const img = document.createElement('img');
        img.src = c.content;
        body.appendChild(img);
      } else if (c.kind === 'widget') {
        const iframe = document.createElement('iframe');
        iframe.setAttribute('sandbox', 'allow-scripts');
        iframe.srcdoc = c.content;
        body.appendChild(iframe);
      } else if (c.kind === 'html') {
        body.innerHTML = c.content;
      } else {
        body.textContent = c.content;
      }

      const resizeGrip = document.createElement('div');
      resizeGrip.className = 'wr-resize';
      resizeGrip.textContent = '◢';
      resizeGrip.title = 'Drag to resize card';
      let resizing = false;
      let startX = 0;
      let startY = 0;
      let startW = c.w || 340;
      let startH = c.h || 240;

      resizeGrip.addEventListener('mousedown', (e) => {
        e.stopPropagation();
        resizing = true;
        startX = e.clientX;
        startY = e.clientY;
        startW = el.offsetWidth;
        startH = el.offsetHeight;
      });
      window.addEventListener('mousemove', (e) => {
        if (!resizing) return;
        const nw = Math.max(220, Math.min(1100, startW + (e.clientX - startX) / zoom));
        const nh = Math.max(140, Math.min(900, startH + (e.clientY - startY) / zoom));
        el.style.width = `${nw}px`;
        el.style.height = `${nh}px`;
      });
      window.addEventListener('mouseup', () => {
        if (!resizing) return;
        resizing = false;
        void aura.warRoomResize(c.id, el.offsetWidth, el.offsetHeight);
      });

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
