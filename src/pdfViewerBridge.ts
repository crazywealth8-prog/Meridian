import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export type PdfFitMode = 'width' | 'page' | 'custom';
export type PdfViewMode = 'continuous' | 'single';

export interface PdfReaderState {
  pageCount: number;
  currentPage: number;
  zoom: number;
  fitMode: PdfFitMode;
  viewMode: PdfViewMode;
  rotation: number;
  showThumbnails: boolean;
  darkPaper: boolean;
  searchQuery: string;
  searchMatches: number[]; // 1-indexed page numbers matching search
  activeMatchIndex: number;
}

export interface PdfReaderController {
  goToPage: (pageNum: number) => void;
  nextPage: () => void;
  prevPage: () => void;
  setZoom: (zoom: number) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  setFitMode: (mode: PdfFitMode) => void;
  setViewMode: (mode: PdfViewMode) => void;
  rotateClockwise: () => void;
  toggleThumbnails: () => void;
  toggleDarkPaper: () => void;
  search: (query: string) => Promise<void>;
  nextSearchMatch: () => void;
  prevSearchMatch: () => void;
  toggleFullscreen: (targetEl: HTMLElement) => void;
  printPdf: (pdfUrl: string) => void;
  destroy: () => void;
  getState: () => PdfReaderState;
}

interface MountPdfOptions {
  thumbsContainer: HTMLElement;
  pagesContainer: HTMLElement;
  onStateChange?: (state: PdfReaderState) => void;
  onError?: (message: string) => void;
}

interface MeridianPdfViewerBridge {
  mountReader: (
    urlOrData: string | ArrayBuffer,
    options: MountPdfOptions
  ) => Promise<PdfReaderController>;
}

let globalMountSeq = 0;

async function mountReader(
  urlOrData: string | ArrayBuffer,
  options: MountPdfOptions
): Promise<PdfReaderController> {
  const mountSeq = ++globalMountSeq;
  const { thumbsContainer, pagesContainer, onStateChange, onError } = options;

  let destroyed = false;
  let renderSeq = 0;
  let pdfDoc: pdfjsLib.PDFDocumentProxy | null = null;
  let pageTextCache: Map<number, string> = new Map();
  let pageObserver: IntersectionObserver | null = null;
  let lazyRenderObserver: IntersectionObserver | null = null;
  let renderedPages = new Set<number>();
  let renderingPages = new Set<number>();

  const state: PdfReaderState = {
    pageCount: 0,
    currentPage: 1,
    zoom: 1,
    fitMode: 'width',
    viewMode: 'continuous',
    rotation: 0,
    showThumbnails: true,
    darkPaper: false,
    searchQuery: '',
    searchMatches: [],
    activeMatchIndex: -1,
  };

  function emitState() {
    if (!destroyed && typeof onStateChange === 'function') {
      onStateChange({ ...state, searchMatches: [...state.searchMatches] });
    }
  }

  function showLoadingMessage(msg: string) {
    pagesContainer.innerHTML = '';
    const el = document.createElement('div');
    el.className = 'notes-pdf-status';
    el.textContent = msg;
    pagesContainer.appendChild(el);
  }

  showLoadingMessage('LOADING PDF DOCUMENT…');
  thumbsContainer.innerHTML = '';

  const loadParams =
    typeof urlOrData === 'string'
      ? { url: urlOrData }
      : { data: new Uint8Array(urlOrData) };

  const loadingTask = pdfjsLib.getDocument(loadParams);

  try {
    pdfDoc = await loadingTask.promise;
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : 'Unable to load PDF document.';
    showLoadingMessage('COULD NOT RENDER PDF INLINE. USE OPEN PDF OR DOWNLOAD.');
    if (typeof onError === 'function') onError(msg);
    throw err;
  }

  if (destroyed || mountSeq !== globalMountSeq) {
    try {
      await loadingTask.destroy();
    } catch {
      // ignore
    }
    throw new Error('Mount superseded');
  }

  state.pageCount = pdfDoc.numPages;
  emitState();

  function updateActiveThumbHighlight() {
    thumbsContainer.querySelectorAll('.pdf-thumb-btn').forEach((btn) => {
      const p = Number((btn as HTMLElement).dataset.page || 0);
      btn.classList.toggle('active', p === state.currentPage);
      btn.classList.toggle(
        'match',
        state.searchMatches.includes(p)
      );
    });
  }

  function computeScaleForPage(
    baseViewport: { width: number; height: number }
  ): number {
    const availW = Math.max(300, (pagesContainer.clientWidth || 760) - 44);
    const availH = Math.max(420, (pagesContainer.clientHeight || 620) - 56);
    if (state.fitMode === 'width') {
      return Math.min(2.0, availW / baseViewport.width) * state.zoom;
    }
    if (state.fitMode === 'page') {
      const scaleW = availW / baseViewport.width;
      const scaleH = availH / baseViewport.height;
      return Math.min(scaleW, scaleH) * state.zoom;
    }
    return state.zoom;
  }

  async function renderThumbnails() {
    if (!pdfDoc || destroyed) return;
    thumbsContainer.innerHTML = '';
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);

    for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum += 1) {
      if (destroyed || mountSeq !== globalMountSeq) return;
      const page = await pdfDoc.getPage(pageNum);
      const baseVp = page.getViewport({ scale: 1, rotation: state.rotation });
      const thumbScale = Math.min(0.42, 112 / baseVp.width);
      const vp = page.getViewport({ scale: thumbScale, rotation: state.rotation });

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pdf-thumb-btn' + (pageNum === state.currentPage ? ' active' : '');
      btn.dataset.page = String(pageNum);
      btn.setAttribute('aria-label', `Jump to page ${pageNum}`);

      const canvas = document.createElement('canvas');
      canvas.className = 'pdf-thumb-canvas';
      canvas.width = Math.max(1, Math.floor(vp.width * dpr));
      canvas.height = Math.max(1, Math.floor(vp.height * dpr));
      canvas.style.width = `${Math.floor(vp.width)}px`;
      canvas.style.height = `${Math.floor(vp.height)}px`;

      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;
      }

      const label = document.createElement('span');
      label.className = 'pdf-thumb-label';
      label.textContent = String(pageNum).padStart(2, '0');

      btn.appendChild(canvas);
      btn.appendChild(label);
      btn.addEventListener('click', () => {
        goToPage(pageNum);
      });

      thumbsContainer.appendChild(btn);
    }
    updateActiveThumbHighlight();
  }

  async function renderSinglePage(pageNum: number, mySeq: number) {
    if (!pdfDoc || destroyed || mySeq !== renderSeq) return;
    if (renderedPages.has(pageNum) || renderingPages.has(pageNum)) return;
    const sheet = pagesContainer.querySelector(
      `.notes-pdf-sheet[data-page="${pageNum}"]`
    ) as HTMLElement | null;
    if (!sheet) return;
    const pageStage = sheet.querySelector('.pdf-page-stage') as HTMLElement | null;
    if (!pageStage) return;

    renderingPages.add(pageNum);
    try {
      const dpr = Math.min(window.devicePixelRatio || 1, 2.0);
      const page = await pdfDoc.getPage(pageNum);
      if (destroyed || mySeq !== renderSeq) return;

      const baseVp = page.getViewport({ scale: 1, rotation: state.rotation });
      const scale = computeScaleForPage(baseVp);
      const vp = page.getViewport({ scale, rotation: state.rotation });

      pageStage.style.width = `${Math.floor(vp.width)}px`;
      pageStage.style.height = `${Math.floor(vp.height)}px`;
      pageStage.innerHTML = '';

      const canvas = document.createElement('canvas');
      canvas.className = 'notes-pdf-canvas';
      canvas.width = Math.max(1, Math.floor(vp.width * dpr));
      canvas.height = Math.max(1, Math.floor(vp.height * dpr));
      canvas.style.width = `${Math.floor(vp.width)}px`;
      canvas.style.height = `${Math.floor(vp.height)}px`;

      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;
      }

      if (destroyed || mySeq !== renderSeq) return;

      pageStage.appendChild(canvas);
      renderedPages.add(pageNum);

      // Interactive selectable text overlay so users can highlight & copy PDF text
      try {
        const textLayerDiv = document.createElement('div');
        textLayerDiv.className = 'pdf-text-layer';
        const textContent = await page.getTextContent();
        const combinedText = textContent.items
          .map((item) => ('str' in item ? item.str : ''))
          .join(' ');
        pageTextCache.set(pageNum, combinedText);

        const textLayer = new pdfjsLib.TextLayer({
          textContentSource: textContent,
          container: textLayerDiv,
          viewport: vp,
        });
        await textLayer.render();
        if (!destroyed && mySeq === renderSeq) {
          pageStage.appendChild(textLayerDiv);
        }
      } catch {
        // Canvas still renders cleanly even if text layer fails on a scanned page
      }
    } finally {
      renderingPages.delete(pageNum);
    }
  }

  async function renderPages() {
    if (!pdfDoc || destroyed) return;
    const mySeq = ++renderSeq;

    if (pageObserver) {
      pageObserver.disconnect();
      pageObserver = null;
    }
    if (lazyRenderObserver) {
      lazyRenderObserver.disconnect();
      lazyRenderObserver = null;
    }
    renderedPages = new Set<number>();
    renderingPages = new Set<number>();

    pagesContainer.innerHTML = '';
    pagesContainer.classList.toggle('pdf-dark-paper', state.darkPaper);

    const pagesToRender: number[] =
      state.viewMode === 'single'
        ? [Math.max(1, Math.min(state.pageCount, state.currentPage))]
        : Array.from({ length: state.pageCount }, (_, i) => i + 1);

    // Measure page 1 once so placeholder sheets reserve accurate dimensions immediately
    const samplePage = await pdfDoc.getPage(pagesToRender[0] || 1);
    if (destroyed || mySeq !== renderSeq) return;
    const sampleBaseVp = samplePage.getViewport({ scale: 1, rotation: state.rotation });
    const sampleScale = computeScaleForPage(sampleBaseVp);
    const sampleVp = samplePage.getViewport({ scale: sampleScale, rotation: state.rotation });
    const estW = Math.floor(sampleVp.width);
    const estH = Math.floor(sampleVp.height);

    for (const pageNum of pagesToRender) {
      const sheet = document.createElement('div');
      sheet.className = 'notes-pdf-sheet';
      sheet.dataset.page = String(pageNum);

      const sheetHeader = document.createElement('div');
      sheetHeader.className = 'notes-pdf-sheet-label';
      const isMatch = state.searchMatches.includes(pageNum);
      sheetHeader.textContent =
        `PAGE ${pageNum} / ${state.pageCount}` +
        (isMatch ? ' · MATCH' : '');
      if (isMatch) {
        sheetHeader.classList.add('is-match');
      }

      const pageStage = document.createElement('div');
      pageStage.className = 'pdf-page-stage';
      pageStage.style.width = `${estW}px`;
      pageStage.style.height = `${estH}px`;

      sheet.appendChild(sheetHeader);
      sheet.appendChild(pageStage);
      pagesContainer.appendChild(sheet);
    }

    if (typeof IntersectionObserver !== 'undefined') {
      lazyRenderObserver = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            const p = Number((entry.target as HTMLElement).dataset.page || 0);
            if (p >= 1) {
              void renderSinglePage(p, mySeq);
            }
          }
        },
        { root: pagesContainer, rootMargin: '600px 0px', threshold: 0.01 }
      );
      pagesContainer.querySelectorAll('.notes-pdf-sheet').forEach((el) => {
        lazyRenderObserver?.observe(el);
      });
    }

    if (state.viewMode === 'continuous' && typeof IntersectionObserver !== 'undefined') {
      pageObserver = new IntersectionObserver(
        (entries) => {
          let bestPage = state.currentPage;
          let bestRatio = 0;
          for (const entry of entries) {
            if (entry.isIntersecting && entry.intersectionRatio > bestRatio) {
              bestRatio = entry.intersectionRatio;
              const p = Number((entry.target as HTMLElement).dataset.page || 0);
              if (p >= 1) bestPage = p;
            }
          }
          if (bestRatio > 0 && bestPage !== state.currentPage) {
            state.currentPage = bestPage;
            updateActiveThumbHighlight();
            emitState();
          }
        },
        { root: pagesContainer, threshold: [0.25, 0.5, 0.75] }
      );
      pagesContainer.querySelectorAll('.notes-pdf-sheet').forEach((el) => {
        pageObserver?.observe(el);
      });
    }

    // Prioritize current page immediately, then pre-render neighbors
    const activePage = Math.max(1, Math.min(state.pageCount, state.currentPage));
    await renderSinglePage(activePage, mySeq);
    if (state.viewMode === 'continuous') {
      if (activePage + 1 <= state.pageCount) {
        void renderSinglePage(activePage + 1, mySeq);
      }
      if (activePage - 1 >= 1) {
        void renderSinglePage(activePage - 1, mySeq);
      }
    }

    updateActiveThumbHighlight();
    emitState();
  }

  function goToPage(pageNum: number) {
    if (!state.pageCount) return;
    const target = Math.max(1, Math.min(state.pageCount, Math.floor(pageNum)));
    state.currentPage = target;
    updateActiveThumbHighlight();
    emitState();

    if (state.viewMode === 'single') {
      void renderPages();
      return;
    }

    void renderSinglePage(target, renderSeq);
    if (target + 1 <= state.pageCount) {
      void renderSinglePage(target + 1, renderSeq);
    }

    const sheetEl = pagesContainer.querySelector(
      `.notes-pdf-sheet[data-page="${target}"]`
    ) as HTMLElement | null;
    if (sheetEl) {
      sheetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function nextPage() {
    goToPage(state.currentPage + 1);
  }

  function prevPage() {
    goToPage(state.currentPage - 1);
  }

  function setZoom(zoom: number) {
    state.zoom = Math.max(0.5, Math.min(2.4, Math.round(zoom * 100) / 100));
    emitState();
    void renderPages();
  }

  function zoomIn() {
    setZoom(state.zoom + 0.15);
  }

  function zoomOut() {
    setZoom(state.zoom - 0.15);
  }

  function setFitMode(mode: PdfFitMode) {
    state.fitMode = mode;
    state.zoom = 1;
    emitState();
    void renderPages();
  }

  function setViewMode(mode: PdfViewMode) {
    if (state.viewMode === mode) return;
    state.viewMode = mode;
    emitState();
    void renderPages();
  }

  function rotateClockwise() {
    state.rotation = (state.rotation + 90) % 360;
    emitState();
    void renderThumbnails();
    void renderPages();
  }

  function toggleThumbnails() {
    state.showThumbnails = !state.showThumbnails;
    emitState();
  }

  function toggleDarkPaper() {
    state.darkPaper = !state.darkPaper;
    pagesContainer.classList.toggle('pdf-dark-paper', state.darkPaper);
    emitState();
  }

  async function ensureAllPageTextLoaded() {
    if (!pdfDoc) return;
    for (let p = 1; p <= pdfDoc.numPages; p += 1) {
      if (pageTextCache.has(p)) continue;
      try {
        const page = await pdfDoc.getPage(p);
        const content = await page.getTextContent();
        const text = content.items
          .map((item) => ('str' in item ? item.str : ''))
          .join(' ');
        pageTextCache.set(p, text);
      } catch {
        pageTextCache.set(p, '');
      }
    }
  }

  async function search(query: string) {
    const clean = query.trim();
    state.searchQuery = clean;
    if (!clean) {
      state.searchMatches = [];
      state.activeMatchIndex = -1;
      updateActiveThumbHighlight();
      pagesContainer.querySelectorAll('.notes-pdf-sheet-label').forEach((lbl) => {
        lbl.classList.remove('is-match');
        const p = Number((lbl.parentElement as HTMLElement)?.dataset.page || 0);
        if (p) lbl.textContent = `PAGE ${p} / ${state.pageCount}`;
      });
      emitState();
      return;
    }

    await ensureAllPageTextLoaded();
    const needle = clean.toLowerCase();
    const matches: number[] = [];
    for (let p = 1; p <= state.pageCount; p += 1) {
      const hay = (pageTextCache.get(p) || '').toLowerCase();
      if (hay.includes(needle)) {
        matches.push(p);
      }
    }

    state.searchMatches = matches;
    state.activeMatchIndex = matches.length ? 0 : -1;
    pagesContainer.querySelectorAll('.notes-pdf-sheet-label').forEach((lbl) => {
      const p = Number((lbl.parentElement as HTMLElement)?.dataset.page || 0);
      const matched = matches.includes(p);
      lbl.classList.toggle('is-match', matched);
      if (p) lbl.textContent = `PAGE ${p} / ${state.pageCount}` + (matched ? ' · MATCH' : '');
    });
    updateActiveThumbHighlight();
    emitState();

    if (matches.length) {
      goToPage(matches[0]);
    }
  }

  function nextSearchMatch() {
    if (!state.searchMatches.length) return;
    state.activeMatchIndex = (state.activeMatchIndex + 1) % state.searchMatches.length;
    goToPage(state.searchMatches[state.activeMatchIndex]);
  }

  function prevSearchMatch() {
    if (!state.searchMatches.length) return;
    state.activeMatchIndex =
      (state.activeMatchIndex - 1 + state.searchMatches.length) % state.searchMatches.length;
    goToPage(state.searchMatches[state.activeMatchIndex]);
  }

  function toggleFullscreen(targetEl: HTMLElement) {
    if (!document.fullscreenElement) {
      if (targetEl.requestFullscreen) {
        void targetEl.requestFullscreen();
      }
    } else if (document.exitFullscreen) {
      void document.exitFullscreen();
    }
  }

  function printPdf(pdfUrl: string) {
    const existing = document.getElementById('meridian-pdf-print-frame');
    if (existing) existing.remove();
    const frame = document.createElement('iframe');
    frame.id = 'meridian-pdf-print-frame';
    frame.style.position = 'fixed';
    frame.style.right = '0';
    frame.style.bottom = '0';
    frame.style.width = '1px';
    frame.style.height = '1px';
    frame.style.opacity = '0';
    frame.style.pointerEvents = 'none';
    frame.src = pdfUrl;
    frame.onload = () => {
      try {
        frame.contentWindow?.focus();
        frame.contentWindow?.print();
      } catch {
        // fallback handled by browser
      }
    };
    document.body.appendChild(frame);
  }

  function destroy() {
    destroyed = true;
    renderSeq += 1;
    if (pageObserver) {
      pageObserver.disconnect();
      pageObserver = null;
    }
    if (lazyRenderObserver) {
      lazyRenderObserver.disconnect();
      lazyRenderObserver = null;
    }
    try {
      void loadingTask.destroy();
    } catch {
      // ignore
    }
  }

  // Kick off progressive render of pages + thumbnails without blocking toolbar controls
  void renderPages();
  void renderThumbnails();

  return {
    goToPage,
    nextPage,
    prevPage,
    setZoom,
    zoomIn,
    zoomOut,
    setFitMode,
    setViewMode,
    rotateClockwise,
    toggleThumbnails,
    toggleDarkPaper,
    search,
    nextSearchMatch,
    prevSearchMatch,
    toggleFullscreen,
    printPdf,
    destroy,
    getState: () => ({ ...state, searchMatches: [...state.searchMatches] }),
  };
}

const bridge: MeridianPdfViewerBridge = {
  mountReader,
};

(window as unknown as { __MERIDIAN_PDF_VIEWER__?: MeridianPdfViewerBridge }).__MERIDIAN_PDF_VIEWER__ =
  bridge;
window.dispatchEvent(new CustomEvent('meridian:pdf-viewer-ready'));
