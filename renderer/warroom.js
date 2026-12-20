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
      if (c.kind === 'widget') el.style.height = `${c.h || 320}px`;

      const head = document.createElement('div');
      head.className = 'wr-card-head';

      const title = document.createElement('div');
      title.className = 'wr-card-title';
      title.textContent = c.title || 'Card';

      const del = document.createElement('button');
      del.className = 'wr-card-del';
      del.textContent = '✕';
      del.title = 'Remove card';
      del.addEventListener('click', (e) => {
        e.stopPropagation();
        void aura.warRoomRemove(c.id);
      });

      head.appendChild(title);
      head.appendChild(del);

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

      el.appendChild(head);
      el.appendChild(body);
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
