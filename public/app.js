(function () {
  'use strict';

  const DEFAULT_PREFS = {
    theme: 'paper',
    font: 'editorial',
    fontSize: 16.5,
    lineHeight: 1.82,
    readingWidth: 820,
    tableStyle: 'booktabs',
    sidebarCollapsed: false
  };

  const STORAGE_KEY = 'lumina_md_prefs_v1';

  const state = {
    currentPath: null,
    currentDir: null,
    currentName: '',
    isDiskFile: false,
    isDemo: false,
    content: '',
    savedContent: '',
    lastMtimeMs: 0,
    editMode: false,
    dirty: false,
    eventSource: null,
    treeData: null,
    tocItems: [],
    prefs: loadPrefs()
  };

  const engine = window.LuminaMathEngine.createMarkdownEngine();

  // DOM References
  const $ = (id) => document.getElementById(id);
  const elHtml = document.documentElement;
  const elWorkspace = $('workspace');
  const elProgress = $('reading-progress');
  const elDocFilename = $('doc-filename');
  const elDocTitleWrap = $('doc-title-wrap');
  const elLiveDot = $('live-indicator');
  const elDirtyBadge = $('dirty-badge');
  const elOutput = $('markdown-output');
  const elReaderPane = $('reader-pane');
  const elEditorPane = $('editor-pane');
  const elEditor = $('md-editor');
  const elTocList = $('toc-list');
  const elFileTree = $('file-tree');
  const elTreeRootLabel = $('tree-root-label');
  const elFileFilter = $('file-filter');
  const elRecentList = $('recent-list');
  const elDocStats = $('doc-stats');
  const elSettingsPopover = $('settings-popover');
  const elBtnSettings = $('btn-settings');
  const elBtnSave = $('btn-save');
  const elBtnEdit = $('btn-toggle-edit');
  const elEditBtnLabel = $('edit-btn-label');
  const elDropOverlay = $('drop-overlay');
  const elLightbox = $('lightbox');
  const elLightboxImg = $('lightbox-img');
  const elLightboxCaption = $('lightbox-caption');
  const elToast = $('toast');

  // --- Preferences ---
  function loadPrefs() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return { ...DEFAULT_PREFS, ...saved };
    } catch {
      return { ...DEFAULT_PREFS };
    }
  }

  function savePrefs() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.prefs));
    } catch { /* ignore */ }
  }

  function applyPrefs(rerenderMermaid = false) {
    const p = state.prefs;
    elHtml.setAttribute('data-theme', p.theme);
    elHtml.setAttribute('data-font', p.font);
    elHtml.setAttribute('data-table', p.tableStyle);
    elHtml.style.setProperty('--font-size', `${p.fontSize}px`);
    elHtml.style.setProperty('--line-height', String(p.lineHeight));
    elHtml.style.setProperty('--reading-width', `${p.readingWidth}px`);

    elWorkspace.classList.toggle('sidebar-collapsed', Boolean(p.sidebarCollapsed));

    // Toggle highlight.js light vs dark CSS
    const isDark = p.theme === 'dark';
    $('hljs-theme-light').disabled = isDark;
    $('hljs-theme-dark').disabled = !isDark;

    // Sync controls
    document.querySelectorAll('#theme-grid .theme-chip').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.themeVal === p.theme);
    });
    document.querySelectorAll('#font-segmented .seg-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.fontVal === p.font);
    });
    document.querySelectorAll('#table-segmented .seg-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tableVal === p.tableStyle);
    });

    $('range-fontsize').value = p.fontSize;
    $('val-fontsize').textContent = `${p.fontSize}px`;
    $('range-lineheight').value = p.lineHeight;
    $('val-lineheight').textContent = Number(p.lineHeight).toFixed(2);
    $('range-width').value = p.readingWidth;
    $('val-width').textContent = `${p.readingWidth}px`;

    if (rerenderMermaid) {
      renderMermaidDiagrams();
    }
  }

  // --- Toast ---
  let toastTimer = null;
  function showToast(msg, duration = 2200) {
    elToast.textContent = msg;
    elToast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      elToast.classList.remove('show');
    }, duration);
  }

  // --- Clipboard helper ---
  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    }
  }

  // --- Mermaid Rendering ---
  let mermaidCounter = 0;
  async function renderMermaidDiagrams() {
    if (!window.mermaid) return;
    const blocks = elOutput.querySelectorAll('.mermaid-block');
    if (!blocks.length) return;

    const isDark = state.prefs.theme === 'dark';
    window.mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'loose',
      theme: isDark ? 'dark' : 'neutral',
      fontFamily: getComputedStyle(elHtml).getPropertyValue('--font-sans')
    });

    for (const block of blocks) {
      const code = block.dataset.mermaid || '';
      if (!code.trim()) continue;
      const id = `lumina-mermaid-${++mermaidCounter}`;
      try {
        const { svg } = await window.mermaid.render(id, code);
        block.innerHTML = svg;
      } catch (err) {
        block.innerHTML = `<pre class="mermaid-source">Mermaid 渲染失败: ${err.message || err}\n\n${code}</pre>`;
      }
    }
  }

  // --- Render Document ---
  function renderDocument(markdownText, preserveScroll = false) {
    const prevScrollTop = elReaderPane.scrollTop;
    const result = engine.render(markdownText, { baseDir: state.currentDir || '' });

    elOutput.innerHTML = result.html;
    state.tocItems = result.toc;
    renderToc(result.toc);
    renderMermaidDiagrams();

    const { totalWords, readMinutes, mathCount } = result.stats;
    const parts = [`约 ${totalWords.toLocaleString()} 字`];
    if (mathCount > 0) parts.push(`${mathCount} 处公式`);
    parts.push(`预计阅读 ${readMinutes} 分钟`);
    elDocStats.textContent = parts.join(' · ');

    if (preserveScroll) {
      elReaderPane.scrollTop = prevScrollTop;
    } else {
      elReaderPane.scrollTop = 0;
    }
    updateScrollProgressAndSpy();
  }

  // --- TOC ---
  function renderToc(items) {
    if (!items.length) {
      elTocList.innerHTML = '<div class="toc-empty">当前文档暂无标题大纲</div>';
      return;
    }
    const minLevel = Math.min(...items.map((h) => h.level));
    const frag = document.createDocumentFragment();
    for (const item of items) {
      const a = document.createElement('a');
      const relLevel = Math.min(6, item.level - minLevel + 1);
      a.className = `toc-item level-${relLevel}`;
      a.href = `#${item.id}`;
      a.textContent = item.text;
      a.title = item.text;
      a.dataset.targetId = item.id;
      a.addEventListener('click', (e) => {
        e.preventDefault();
        const heading = document.getElementById(item.id);
        if (heading) {
          heading.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
      frag.appendChild(a);
    }
    elTocList.innerHTML = '';
    elTocList.appendChild(frag);
  }

  function updateScrollProgressAndSpy() {
    const scrollTop = elReaderPane.scrollTop;
    const maxScroll = elReaderPane.scrollHeight - elReaderPane.clientHeight;
    const pct = maxScroll > 0 ? Math.min(100, (scrollTop / maxScroll) * 100) : 0;
    elProgress.style.width = `${pct}%`;

    // TOC scroll spy
    if (!state.tocItems.length) return;
    const paneTop = elReaderPane.getBoundingClientRect().top;
    let activeId = state.tocItems[0].id;
    for (const item of state.tocItems) {
      const el = document.getElementById(item.id);
      if (!el) continue;
      if (el.getBoundingClientRect().top - paneTop <= 80) {
        activeId = item.id;
      } else {
        break;
      }
    }
    elTocList.querySelectorAll('.toc-item').forEach((node) => {
      node.classList.toggle('active', node.dataset.targetId === activeId);
    });
  }

  // --- File Watcher (SSE) ---
  function stopWatching() {
    if (state.eventSource) {
      state.eventSource.close();
      state.eventSource = null;
    }
  }

  function startWatching(filePath) {
    stopWatching();
    if (!filePath || !state.isDiskFile) {
      elLiveDot.classList.add('off');
      elLiveDot.title = '临时拖入文档（未绑定磁盘路径）';
      return;
    }
    elLiveDot.classList.remove('off');
    elLiveDot.title = '已开启实时监控，外部保存自动刷新';

    const es = new EventSource(`/api/watch?path=${encodeURIComponent(filePath)}`);
    state.eventSource = es;

    es.addEventListener('change', async (ev) => {
      try {
        const info = JSON.parse(ev.data || '{}');
        if (info.mtimeMs && Math.abs(info.mtimeMs - state.lastMtimeMs) < 5) {
          return; // our own save
        }
        if (state.dirty) {
          showToast('检测到外部文件已更新（当前有未保存修改）', 3200);
          return;
        }
        const res = await fetch(`/api/file?path=${encodeURIComponent(filePath)}`);
        if (!res.ok) return;
        const data = await res.json();
        state.content = data.content;
        state.savedContent = data.content;
        state.lastMtimeMs = data.mtimeMs;
        if (state.editMode) elEditor.value = data.content;
        renderDocument(data.content, true);

        elLiveDot.classList.add('pulse');
        setTimeout(() => elLiveDot.classList.remove('pulse'), 600);
        showToast('文档已自动刷新', 1600);
      } catch { /* ignore */ }
    });
  }

  // --- Open File / Folder / Recent ---
  function setDirty(flag) {
    state.dirty = flag;
    elDirtyBadge.classList.toggle('hidden', !flag);
    elBtnSave.classList.toggle('hidden', !(state.editMode && state.isDiskFile && flag));
  }

  function updateUrlParam(filePath) {
    try {
      const url = new URL(window.location.href);
      if (filePath && !state.isDemo) {
        url.searchParams.set('file', filePath);
        url.searchParams.delete('dir');
      } else {
        url.searchParams.delete('file');
        url.searchParams.delete('dir');
      }
      window.history.replaceState({}, '', url.toString());
    } catch { /* ignore */ }
  }

  async function openDiskFile(filePath, options = {}) {
    const query = filePath ? `?path=${encodeURIComponent(filePath)}` : '';
    const res = await fetch(`/api/file${query}`);
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || '打开文件失败', 3000);
      return false;
    }

    state.currentPath = data.path;
    state.currentDir = data.dir;
    state.currentName = data.name;
    state.isDiskFile = true;
    state.isDemo = Boolean(data.isDemo);
    state.content = data.content;
    state.savedContent = data.content;
    state.lastMtimeMs = data.mtimeMs;
    setDirty(false);

    elDocFilename.textContent = data.isDemo ? `${data.name}（示例文档）` : data.name;
    elDocTitleWrap.title = `${data.path}\n点击在资源管理器中定位`;
    document.title = `${data.name} — Lumina MD`;

    if (state.editMode) {
      elEditor.value = data.content;
    }

    renderDocument(data.content, false);
    startWatching(data.path);
    updateUrlParam(data.path);

    if (!options.skipTree && (!state.treeData || !data.path.toLowerCase().startsWith(state.treeData.root.toLowerCase()))) {
      loadFolderTree(data.dir);
    } else {
      highlightActiveTreeItem();
    }

    loadRecentList();

    if (options.hash) {
      const targetId = decodeURIComponent(options.hash.replace(/^#/, ''));
      setTimeout(() => {
        const el = document.getElementById(targetId);
        if (el) el.scrollIntoView({ behavior: 'smooth' });
      }, 60);
    }
    return true;
  }

  async function loadFolderTree(dirPath) {
    if (!dirPath) return;
    try {
      const res = await fetch(`/api/tree?dir=${encodeURIComponent(dirPath)}`);
      if (!res.ok) return;
      state.treeData = await res.json();
      elTreeRootLabel.textContent = state.treeData.name;
      elTreeRootLabel.title = state.treeData.root;
      renderFileTree(elFileFilter.value.trim());
    } catch { /* ignore */ }
  }

  function renderFileTree(filterText = '') {
    if (!state.treeData || !state.treeData.items.length) {
      elFileTree.innerHTML = '<div class="tree-empty">此目录下暂无 Markdown 文件</div>';
      return;
    }
    const q = filterText.toLowerCase();

    function buildNodes(items) {
      const frag = document.createDocumentFragment();
      for (const item of items) {
        if (item.type === 'dir') {
          const childFrag = buildNodes(item.children);
          if (!childFrag.childNodes.length) continue;

          const wrap = document.createElement('div');
          wrap.className = 'tree-dir';

          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'tree-node-btn';
          btn.innerHTML = `
            <svg class="tree-chevron open" viewBox="0 0 16 16" fill="currentColor"><path d="M6.22 3.22a.75.75 0 0 1 1.06 0l4.25 4.25a.75.75 0 0 1 0 1.06l-4.25 4.25a.751.751 0 0 1-1.042-.018.751.751 0 0 1-.018-1.042L9.94 8 6.22 4.28a.75.75 0 0 1 0-1.06Z"/></svg>
            <span class="tree-node-label">${escapeText(item.name)}</span>
          `;

          const childrenBox = document.createElement('div');
          childrenBox.className = 'tree-dir-children';
          childrenBox.appendChild(childFrag);

          btn.addEventListener('click', () => {
            childrenBox.classList.toggle('collapsed');
            btn.querySelector('.tree-chevron').classList.toggle('open');
          });

          wrap.appendChild(btn);
          wrap.appendChild(childrenBox);
          frag.appendChild(wrap);
        } else {
          if (q && !item.name.toLowerCase().includes(q)) continue;
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'tree-node-btn tree-file-btn';
          btn.dataset.path = item.path;
          btn.title = item.path;
          if (state.currentPath && item.path.toLowerCase() === state.currentPath.toLowerCase()) {
            btn.classList.add('active');
          }
          btn.innerHTML = `
            <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" style="flex-shrink:0;opacity:0.7">
              <path d="M3.5 2.5h5.8L12.5 5.7V13a.8.8 0 0 1-.8.8H3.5a.8.8 0 0 1-.8-.8V3.3a.8.8 0 0 1 .8-.8z"/>
            </svg>
            <span class="tree-node-label">${escapeText(item.name)}</span>
          `;
          btn.addEventListener('click', () => openDiskFile(item.path, { skipTree: true }));
          frag.appendChild(btn);
        }
      }
      return frag;
    }

    const built = buildNodes(state.treeData.items);
    elFileTree.innerHTML = '';
    if (!built.childNodes.length) {
      elFileTree.innerHTML = '<div class="tree-empty">没有匹配的文件</div>';
    } else {
      elFileTree.appendChild(built);
    }
  }

  function highlightActiveTreeItem() {
    elFileTree.querySelectorAll('.tree-file-btn').forEach((btn) => {
      const match = state.currentPath && btn.dataset.path.toLowerCase() === state.currentPath.toLowerCase();
      btn.classList.toggle('active', Boolean(match));
    });
  }

  function escapeText(str) {
    const d = document.createElement('div');
    d.textContent = str;
    return d.innerHTML;
  }

  async function loadRecentList() {
    try {
      const res = await fetch('/api/recent');
      if (!res.ok) return;
      const { items } = await res.json();
      elRecentList.innerHTML = '';
      if (!items || !items.length) {
        elRecentList.innerHTML = '<div class="tree-empty">暂无最近阅读记录<br>点击上方「打开文件」开始阅读</div>';
        return;
      }
      for (const item of items) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'recent-item';
        if (state.currentPath && item.path.toLowerCase() === state.currentPath.toLowerCase()) {
          btn.classList.add('active');
        }
        btn.title = item.path;
        btn.innerHTML = `<span class="recent-name">${escapeText(item.name)}</span><span class="recent-dir">${escapeText(item.dir)}</span>`;
        btn.addEventListener('click', () => openDiskFile(item.path));
        elRecentList.appendChild(btn);
      }
    } catch { /* ignore */ }
  }

  function findFirstFileInTree(items) {
    for (const item of items || []) {
      if (item.type === 'file') return item.path;
      if (item.type === 'dir') {
        const found = findFirstFileInTree(item.children);
        if (found) return found;
      }
    }
    return null;
  }

  async function openFolderWorkflow(dirPath) {
    await loadFolderTree(dirPath);
    switchSidebarTab('files');
    if (state.prefs.sidebarCollapsed) {
      state.prefs.sidebarCollapsed = false;
      savePrefs();
      applyPrefs();
    }
    const first = findFirstFileInTree(state.treeData && state.treeData.items);
    if (first) {
      await openDiskFile(first, { skipTree: true });
    } else {
      showToast('该文件夹中未找到 Markdown 文件', 2500);
    }
  }

  // --- Save & Split Edit Mode ---
  function toggleEditMode(force) {
    state.editMode = typeof force === 'boolean' ? force : !state.editMode;
    elEditorPane.classList.toggle('hidden', !state.editMode);
    $('main-stage').classList.toggle('split-mode', state.editMode);
    elBtnEdit.classList.toggle('active', state.editMode);
    elEditBtnLabel.textContent = state.editMode ? '完成' : '编辑';
    elBtnSave.classList.toggle('hidden', !(state.editMode && state.isDiskFile && state.dirty));

    if (state.editMode) {
      if (window.innerWidth < 1240 && !state.prefs.sidebarCollapsed) {
        elWorkspace.classList.add('sidebar-collapsed');
      }
      elEditor.value = state.content;
      elEditor.focus();
    } else {
      elWorkspace.classList.toggle('sidebar-collapsed', Boolean(state.prefs.sidebarCollapsed));
    }
  }

  async function saveCurrentFile() {
    if (!state.isDiskFile || !state.currentPath) {
      showToast('拖入的临时文件无法直接覆写，请通过「打开文件」打开', 3000);
      return;
    }
    try {
      const res = await fetch('/api/file', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: state.currentPath, content: state.content })
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || '保存失败', 3000);
        return;
      }
      state.savedContent = state.content;
      state.lastMtimeMs = data.mtimeMs;
      setDirty(false);
      showToast('已保存', 1500);
    } catch (err) {
      showToast(`保存失败: ${err.message}`, 3000);
    }
  }

  // --- Sidebar Tab Switcher ---
  function switchSidebarTab(tabName) {
    document.querySelectorAll('.sidebar-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabName);
    });
    document.querySelectorAll('.sidebar-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === `panel-${tabName}`);
    });
  }

  // --- Bind Events ---
  function bindEvents() {
    // Sidebar toggle & tabs
    $('btn-toggle-sidebar').addEventListener('click', () => {
      state.prefs.sidebarCollapsed = !state.prefs.sidebarCollapsed;
      savePrefs();
      applyPrefs();
    });

    document.querySelectorAll('.sidebar-tab').forEach((btn) => {
      btn.addEventListener('click', () => switchSidebarTab(btn.dataset.tab));
    });

    // Open demo
    $('btn-open-demo').addEventListener('click', () => openDiskFile(null));

    // Native File Picker
    $('btn-open-file').addEventListener('click', async () => {
      try {
        const res = await fetch('/api/pick-file', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ initialDir: state.currentDir })
        });
        const data = await res.json();
        if (data.path) {
          await openDiskFile(data.path);
        }
      } catch (err) {
        showToast(`打开文件对话框失败: ${err.message}`, 3000);
      }
    });

    // Native Folder Picker
    $('btn-open-folder').addEventListener('click', async () => {
      try {
        const res = await fetch('/api/pick-folder', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ initialDir: state.currentDir })
        });
        const data = await res.json();
        if (data.path) {
          await openFolderWorkflow(data.path);
        }
      } catch (err) {
        showToast(`打开文件夹对话框失败: ${err.message}`, 3000);
      }
    });

    // Reveal current file in Explorer
    elDocTitleWrap.addEventListener('click', async () => {
      if (!state.isDiskFile || !state.currentPath) return;
      await fetch('/api/reveal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: state.currentPath })
      });
    });

    // Clear recent
    $('btn-clear-recent').addEventListener('click', async () => {
      await fetch('/api/recent', { method: 'DELETE' });
      loadRecentList();
      showToast('已清空最近记录');
    });

    // File tree filter
    elFileFilter.addEventListener('input', () => {
      renderFileTree(elFileFilter.value.trim());
    });

    // Edit & Save
    elBtnEdit.addEventListener('click', () => toggleEditMode());
    elBtnSave.addEventListener('click', () => saveCurrentFile());

    let editTimer = null;
    elEditor.addEventListener('input', () => {
      state.content = elEditor.value;
      setDirty(state.content !== state.savedContent);
      clearTimeout(editTimer);
      editTimer = setTimeout(() => {
        renderDocument(state.content, true);
      }, 140);
    });

    elEditor.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') {
        e.preventDefault();
        const start = elEditor.selectionStart;
        const end = elEditor.selectionEnd;
        elEditor.value = elEditor.value.slice(0, start) + '  ' + elEditor.value.slice(end);
        elEditor.selectionStart = elEditor.selectionEnd = start + 2;
        elEditor.dispatchEvent(new Event('input'));
      }
    });

    // Print / Export PDF
    $('btn-print').addEventListener('click', () => window.print());

    // Scroll to top & scroll progress
    $('btn-scroll-top').addEventListener('click', () => {
      elReaderPane.scrollTo({ top: 0, behavior: 'smooth' });
    });
    elReaderPane.addEventListener('scroll', updateScrollProgressAndSpy, { passive: true });

    // Settings popover
    elBtnSettings.addEventListener('click', (e) => {
      e.stopPropagation();
      elSettingsPopover.classList.toggle('hidden');
      elBtnSettings.classList.toggle('active', !elSettingsPopover.classList.contains('hidden'));
    });
    document.addEventListener('click', (e) => {
      if (!elSettingsPopover.classList.contains('hidden') && !elSettingsPopover.contains(e.target) && e.target !== elBtnSettings) {
        elSettingsPopover.classList.add('hidden');
        elBtnSettings.classList.remove('active');
      }
    });

    $('theme-grid').addEventListener('click', (e) => {
      const btn = e.target.closest('.theme-chip');
      if (!btn) return;
      state.prefs.theme = btn.dataset.themeVal;
      savePrefs();
      applyPrefs(true);
    });

    $('font-segmented').addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      state.prefs.font = btn.dataset.fontVal;
      savePrefs();
      applyPrefs();
    });

    $('table-segmented').addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      state.prefs.tableStyle = btn.dataset.tableVal;
      savePrefs();
      applyPrefs();
    });

    $('range-fontsize').addEventListener('input', (e) => {
      state.prefs.fontSize = Number(e.target.value);
      savePrefs();
      applyPrefs();
    });

    $('range-lineheight').addEventListener('input', (e) => {
      state.prefs.lineHeight = Number(e.target.value);
      savePrefs();
      applyPrefs();
    });

    $('range-width').addEventListener('input', (e) => {
      state.prefs.readingWidth = Number(e.target.value);
      savePrefs();
      applyPrefs();
    });

    $('btn-reset-settings').addEventListener('click', () => {
      state.prefs = { ...DEFAULT_PREFS, sidebarCollapsed: state.prefs.sidebarCollapsed };
      savePrefs();
      applyPrefs(true);
      showToast('已恢复默认排版设置');
    });

    // Document Interactions (Copy code, Double-click LaTeX, Zoom images, Local .md links)
    elOutput.addEventListener('click', async (e) => {
      // Copy code button
      const copyBtn = e.target.closest('.code-copy-btn');
      if (copyBtn) {
        const wrap = copyBtn.closest('.code-block-wrap');
        const codeEl = wrap && wrap.querySelector('pre code');
        if (codeEl && await copyText(codeEl.textContent || '')) {
          copyBtn.classList.add('copied');
          const label = copyBtn.querySelector('span');
          if (label) label.textContent = '已复制';
          showToast('已复制代码');
          setTimeout(() => {
            copyBtn.classList.remove('copied');
            if (label) label.textContent = '复制';
          }, 1600);
        }
        return;
      }

      // Lightbox zoom image
      const img = e.target.closest('img.zoomable-img');
      if (img) {
        elLightboxImg.src = img.src;
        elLightboxImg.alt = img.alt || '';
        elLightboxCaption.textContent = img.alt || '';
        elLightbox.classList.remove('hidden');
        return;
      }

      // Local relative .md links
      const mdLink = e.target.closest('a[data-md-link]');
      if (mdLink && state.currentDir) {
        e.preventDefault();
        const rawHref = mdLink.getAttribute('data-md-link') || '';
        const [relPart, hashPart] = rawHref.split('#');
        const decodedRel = decodeURIComponent(relPart);
        const sep = state.currentDir.includes('\\') ? '\\' : '/';
        const joined = `${state.currentDir}${sep}${decodedRel.replace(/\//g, sep)}`;
        await openDiskFile(joined, { hash: hashPart ? `#${hashPart}` : '' });
      }
    });

    // Double-click any math formula -> copy raw LaTeX source!
    elOutput.addEventListener('dblclick', async (e) => {
      const mathEl = e.target.closest('.math-inline, .math-display');
      if (!mathEl) return;
      const tex = mathEl.getAttribute('data-latex');
      if (tex && await copyText(tex)) {
        showToast('已复制 LaTeX 源码');
      }
    });

    // Lightbox dismiss
    elLightbox.addEventListener('click', () => {
      elLightbox.classList.add('hidden');
      elLightboxImg.src = '';
    });

    // Drag & Drop .md file into window
    let dragDepth = 0;
    window.addEventListener('dragenter', (e) => {
      if (e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')) {
        e.preventDefault();
        dragDepth++;
        elDropOverlay.classList.remove('hidden');
      }
    });
    window.addEventListener('dragover', (e) => {
      if (e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')) {
        e.preventDefault();
      }
    });
    window.addEventListener('dragleave', () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) elDropOverlay.classList.add('hidden');
    });
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      dragDepth = 0;
      elDropOverlay.classList.add('hidden');
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        stopWatching();
        state.currentPath = null;
        state.currentDir = null;
        state.currentName = file.name;
        state.isDiskFile = false;
        state.isDemo = false;
        state.content = String(reader.result || '');
        state.savedContent = state.content;
        setDirty(false);
        elLiveDot.classList.add('off');
        elDocFilename.textContent = file.name;
        elDocTitleWrap.title = `${file.name}（拖入预览）`;
        document.title = `${file.name} — Lumina MD`;
        if (state.editMode) elEditor.value = state.content;
        renderDocument(state.content, false);
        showToast(`已打开 ${file.name}`);
      };
      reader.readAsText(file, 'utf-8');
    });

    // Global Keyboard Shortcuts
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        elLightbox.classList.add('hidden');
        elSettingsPopover.classList.add('hidden');
        elBtnSettings.classList.remove('active');
        return;
      }
      if (e.ctrlKey || e.metaKey) {
        const k = e.key.toLowerCase();
        if (k === 'b') {
          e.preventDefault();
          $('btn-toggle-sidebar').click();
        } else if (k === 'o') {
          e.preventDefault();
          $('btn-open-file').click();
        } else if (k === 'e') {
          e.preventDefault();
          toggleEditMode();
        } else if (k === 's') {
          if (state.editMode) {
            e.preventDefault();
            saveCurrentFile();
          }
        }
      }
    });
  }

  // --- Bootstrap ---
  async function init() {
    applyPrefs();
    bindEvents();

    const params = new URLSearchParams(window.location.search);
    const initialFile = params.get('file');
    const initialDir = params.get('dir');

    if (initialFile) {
      await openDiskFile(initialFile);
    } else if (initialDir) {
      await openFolderWorkflow(initialDir);
    } else {
      await openDiskFile(null);
    }
  }

  init();
})();
