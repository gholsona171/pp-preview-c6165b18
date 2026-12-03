/* A part's original document, drawn inside the app (ported from pwa/app.js loadPdfjs,
   clearPdfPages, openPdf, closePdf). window.open of a downloaded file is blocked on iOS,
   so PDF.js (vendor/pdfjs, loaded the first time a PDF is opened) draws each page here.
   The file comes live through get_course_pdf, so cancelling an account closes it at
   once, and nothing durable is handed out. A book pillar opens at its pdf_page. */

import { href, sourcePdf } from './data.js';
import { coursePdfBytes } from './supa.js';
import { titleOf } from './model.js';
import { esc } from './view.js';

let pdfjs = null;
let job = 0;   // a newer open, or leaving the screen, cancels a drawing in progress

async function loadPdfjs() {
  if (!pdfjs) {
    const lib = await import('./vendor/pdfjs/pdf.min.js');
    lib.GlobalWorkerOptions.workerSrc = new URL('vendor/pdfjs/pdf.worker.min.js', location.href).href;
    pdfjs = lib;
  }
  return pdfjs;
}

/** Draws the document of part `id` in `el`. Returns a stop function for the router. */
export function renderPdf(el, course, id, go) {
  const spec = course.spec;
  const mine = ++job;
  el.innerHTML = `<div class="top"><button class="pill-btn" id="back">‹ Back to reading</button></div>
    <h1 class="hero" style="font-size:22px;margin:8px 0 4px">${esc(titleOf(course, id))}</h1>
    <div class="meta" id="pdfstatus" role="status">Fetching the PDF...</div>
    <div class="pdfpages" id="pdfpages"></div>`;
  window.scrollTo(0, 0);
  const pages = el.querySelector('#pdfpages');
  const status = (t) => { el.querySelector('#pdfstatus').textContent = t; };
  const stop = () => {
    if (job === mine) job++;
    for (const img of pages.querySelectorAll('img')) URL.revokeObjectURL(img.src);
  };
  el.querySelector('#back').onclick = () => go(href(spec, 'read', id));

  (async () => {
    let doc = null;
    try {
      const src = await sourcePdf(spec, id);
      if (!src) { status('There is no PDF on file for this one.'); return; }
      const [bytes, lib] = await Promise.all([coursePdfBytes(spec.id, src.doc), loadPdfjs()]);
      if (mine !== job) return;
      doc = await lib.getDocument({
        data: bytes, standardFontDataUrl: new URL('vendor/pdfjs/standard_fonts/', location.href).href,
      }).promise;
      // One canvas, pages kept as JPEG images: a stack of live canvases makes iOS kill a tab.
      const canvas = document.createElement('canvas');
      const width = pages.clientWidth || 600;
      const sharp = Math.min(window.devicePixelRatio || 1, 2);
      const target = Math.min(Math.max(1, src.page || 1), doc.numPages);
      for (let n = 1; n <= doc.numPages && mine === job; n++) {
        status(`Drawing page ${n} of ${doc.numPages}...`);
        const page = await doc.getPage(n);
        const viewport = page.getViewport({ scale: (width / page.getViewport({ scale: 1 }).width) * sharp });
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88));
        page.cleanup();
        if (mine !== job || !blob) break;
        const img = new Image();
        img.alt = `Page ${n}`;
        img.src = URL.createObjectURL(blob);
        pages.append(img);
        if (n === target && target > 1) img.scrollIntoView({ block: 'start' });
      }
      canvas.width = canvas.height = 0;
      if (mine === job) status(`${doc.numPages} page${doc.numPages === 1 ? '' : 's'}. Pinch to zoom.`);
    } catch (e) {
      if (mine === job) {
        status(navigator.onLine ? `Could not open the PDF: ${e.message}` : 'The PDF needs a connection. The reading text works offline.');
      }
    } finally {
      doc?.destroy();
    }
  })();
  return stop;
}
