// Helper: Sleep utility
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

const getElementAbsoluteTop = (el, container) => {
  if (!el || !container) return 0;
  return el.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop;
};

// UI State
let isPanelMinimized = false;
let isAccordionOpen = false;
let isProcessing = false;

// 1. DOM SELECTORS & DETECTION HELPER
function findScrollContainer() {
  // 1. Primary: Look for standard Google Drive PDF scroll wrapper class
  let el = document.querySelector('.ndfHFb-c43o5e-jR33ic-aZ2wEe');
  if (el) return el;
  
  // 2. Secondary: Look for element with role="document" that has page/blob elements inside
  const docs = document.querySelectorAll('[role="document"]');
  for (let doc of docs) {
    if (doc.querySelector('.ndfHFb-c43o5e-jR33ic') || doc.querySelector('img[src^="blob:"]') || doc.querySelector('canvas')) {
      return doc.parentElement || doc;
    }
  }
  
  // 3. Fallback: Search for any scrollable container containing PDF pages or blob images
  const divs = document.querySelectorAll('div');
  for (let div of divs) {
    const style = window.getComputedStyle(div);
    if (style.overflowY === 'auto' || style.overflowY === 'scroll') {
      if (div.querySelector('.ndfHFb-c43o5e-jR33ic') || div.querySelector('img[src^="blob:"]') || div.querySelector('canvas')) {
        return div;
      }
    }
  }
  
  return null;
}

function getPageContainers() {
  const container = findScrollContainer();
  if (!container) return [];
  
  // 1. Primary: Find page elements using Google's standard page container class
  let pages = container.querySelectorAll('.ndfHFb-c43o5e-jR33ic');
  if (pages.length > 0) return Array.from(pages);
  
  // 2. Secondary: Find page wrapper elements by querying images with blob URLs
  const images = Array.from(container.querySelectorAll('img')).filter(img => {
    const src = img.src || '';
    return src.startsWith('blob:');
  });
  
  const pageContainers = new Set();
  images.forEach(img => {
    let p = img.parentElement;
    while (p && p.parentElement !== container && p.parentElement?.getAttribute('role') !== 'document') {
      p = p.parentElement;
    }
    if (p) pageContainers.add(p);
  });
  
  if (pageContainers.size > 0) {
    return Array.from(pageContainers).sort((a, b) => getElementAbsoluteTop(a, container) - getElementAbsoluteTop(b, container));
  }
  
  // 3. Fallback: find children of scroll container that look like pages (height > 200px)
  const children = Array.from(container.children);
  const pageCandidates = children.filter(child => {
    const rect = child.getBoundingClientRect();
    return rect.height > 200 && (child.querySelector('img') || child.querySelector('canvas') || child.querySelector('svg'));
  });
  
  return pageCandidates.sort((a, b) => getElementAbsoluteTop(a, container) - getElementAbsoluteTop(b, container));
}

function getCandidatePagesInDOM(container) {
  let pages = Array.from(container.querySelectorAll('.ndfHFb-c43o5e-jR33ic')).filter(p => {
    const h = p.offsetHeight;
    return h > 200 && h < 2000;
  });
  if (pages.length > 0) return pages;
  
  const children = Array.from(container.querySelectorAll('div'));
  const candidates = children.filter(div => {
    const parent = div.parentElement;
    const rect = div.getBoundingClientRect();
    return rect.height > 200 && rect.height < 2000 && (div.querySelector('img') || div.querySelector('canvas')) && 
           (parent === container || parent?.getAttribute('role') === 'document' || parent?.classList.contains('ndfHFb-c43o5e-jR33ic-aZ2wEe'));
  });
  
  return candidates;
}

function getTotalPages(container, pageHeight, pageGap) {
  // Method 1: Try reading from UI toolbar (Case A & B)
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null, false);
  let node;
  const textNodes = [];
  while (node = walk.nextNode()) {
    textNodes.push(node);
  }
  
  for (let i = 0; i < textNodes.length; i++) {
    const text = textNodes[i].nodeValue.trim();
    // Case A: "/ 26" or "/26"
    let match = text.match(/^\/\s*(\d+)$/);
    if (match) {
      const count = parseInt(match[1], 10);
      if (count > 0 && count < 2000) {
        return count;
      }
    }
    
    // Case B: Node is "/", next node is "26"
    if (text === '/') {
      if (i + 1 < textNodes.length) {
        const nextText = textNodes[i+1].nodeValue.trim();
        if (/^\d+$/.test(nextText)) {
          const count = parseInt(nextText, 10);
          if (count > 0 && count < 2000) {
            return count;
          }
        }
      }
    }
  }
  
  // Method 2: Estimate from scrollHeight with safety checks
  const safePageHeight = (typeof pageHeight === 'number' && pageHeight > 100) ? pageHeight : 800;
  const safePageGap = (typeof pageGap === 'number' && pageGap >= 0 && pageGap < 500) ? pageGap : 20;
  
  const divider = safePageHeight + safePageGap;
  const estimated = Math.round(container.scrollHeight / divider);
  
  if (isNaN(estimated) || !isFinite(estimated) || estimated <= 0) {
    return 1;
  }
  return estimated;
}

// 2. IMAGE SCRAPER METHOD
async function getImgDataUrl(img, quality = 0.9) {
  const src = img.src;
  
  // Optimization: If it's a blob, try fetching it directly first to preserve raw bytes
  if (src.startsWith('blob:')) {
    try {
      const response = await fetch(src);
      const blob = await response.blob();
      return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result);
        reader.readAsDataURL(blob);
      });
    } catch (e) {
      console.warn("Direct blob fetch failed, falling back to canvas drawing:", e);
    }
  }
  
  // Fallback: Draw image onto canvas
  return new Promise((resolve, reject) => {
    if (!img.complete) {
      img.onload = () => resolve(draw(img));
      img.onerror = () => reject(new Error("Image load failed"));
    } else {
      resolve(draw(img));
    }
    
    function draw(image) {
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth || image.width;
      canvas.height = image.naturalHeight || image.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0);
      return canvas.toDataURL('image/jpeg', quality);
    }
  });
}

// 3. PARSE PAGE RANGE
function parsePageRange(rangeStr, totalPages) {
  if (!rangeStr || rangeStr.trim().toLowerCase() === 'all') {
    return Array.from({ length: totalPages }, (_, i) => i);
  }
  
  const pages = new Set();
  const parts = rangeStr.split(',');
  
  for (let part of parts) {
    part = part.trim();
    if (part.includes('-')) {
      const [startStr, endStr] = part.split('-');
      const start = parseInt(startStr, 10);
      const end = parseInt(endStr, 10);
      if (!isNaN(start) && !isNaN(end)) {
        const s = Math.max(1, Math.min(start, totalPages));
        const e = Math.max(1, Math.min(end, totalPages));
        const low = Math.min(s, e);
        const high = Math.max(s, e);
        for (let i = low; i <= high; i++) {
          pages.add(i - 1); // 0-indexed
        }
      }
    } else {
      const p = parseInt(part, 10);
      if (!isNaN(p)) {
        const val = Math.max(1, Math.min(p, totalPages));
        pages.add(val - 1); // 0-indexed
      }
    }
  }
  
  return Array.from(pages).sort((a, b) => a - b);
}

// 4. FLOATING PANEL INJECTION & HANDLING
function injectPanel() {
  if (document.getElementById('antigravity-pdf-panel')) return;
  
  const panel = document.createElement('div');
  panel.id = 'antigravity-pdf-panel';
  panel.className = 'antigravity-panel';
  
  // Set default minimized/maximized class based on memory
  if (isPanelMinimized) {
    panel.classList.add('minimized');
  }
  
  panel.innerHTML = `
    <div class="min-logo" title="Expand PDF Tools">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
        <polyline points="7 10 12 15 17 10"/>
        <line x1="12" y1="15" x2="12" y2="3"/>
      </svg>
    </div>
    <div class="panel-content">
      <div class="panel-header">
        <h3 class="panel-title">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
            <polyline points="7 10 12 15 17 10"/>
            <line x1="12" y1="15" x2="12" y2="3"/>
          </svg>
          Drive PDF Utility
        </h3>
        <button class="panel-close-btn" id="antigravity-close-btn" title="Minimize panel">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
          </svg>
        </button>
      </div>
      <div class="panel-body">
        
        <!-- Progress Indicator -->
        <div class="progress-container" id="antigravity-progress">
          <div class="progress-header">
            <span id="antigravity-progress-step">Processing...</span>
            <span id="antigravity-progress-percent">0%</span>
          </div>
          <div class="progress-bar-bg">
            <div class="progress-bar-fill" id="antigravity-progress-fill"></div>
          </div>
          <div class="progress-status" id="antigravity-progress-status">Initializing...</div>
        </div>

        <!-- Text copy unlock switch -->
        <div class="switch-container">
          <div class="switch-label-container">
            <span class="switch-title">Unlock Select & Copy</span>
            <span class="switch-subtitle">Allows text highlighting in viewer</span>
          </div>
          <label class="switch">
            <input type="checkbox" id="antigravity-unlock-toggle" checked>
            <span class="slider"></span>
          </label>
        </div>

        <!-- Download Action -->
        <div class="control-group" style="margin-top: 14px;">
          <button class="btn-primary" id="antigravity-download-btn">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
              <polyline points="7 10 12 15 17 10"/>
              <line x1="12" y1="15" x2="12" y2="3"/>
            </svg>
            Download PDF Copy
          </button>
        </div>

        <!-- Collapsible Tools -->
        <div class="accordion-header" id="antigravity-accordion-trigger">
          <span class="accordion-title">Advanced Options</span>
          <svg class="accordion-icon" id="antigravity-accordion-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="6 9 12 15 18 9"/>
          </svg>
        </div>
        
        <div class="accordion-content" id="antigravity-accordion-content">
          <!-- Page Select -->
          <div class="control-group" style="margin-top: 8px;">
            <label class="control-label">Page Range</label>
            <input type="text" class="input-text" id="antigravity-page-range" placeholder="e.g. All, 1-3, 5, 7-10">
            <div class="hint-text">Leave blank to process all pages.</div>
          </div>

          <!-- Quality Slider -->
          <div class="control-group">
            <label class="control-label">Quality (Compression)</label>
            <div class="slider-input-group">
              <input type="range" class="input-range" id="antigravity-quality" min="10" max="100" value="90">
              <span class="range-val" id="antigravity-quality-val">90%</span>
            </div>
            <div class="hint-text">Lower quality reduces download size.</div>
          </div>

          <!-- Watermark -->
          <div class="control-group">
            <label class="control-label">Watermark Text</label>
            <input type="text" class="input-text" id="antigravity-watermark" placeholder="e.g. DRAFT / COPY">
          </div>

          <!-- OCR Toggle -->
          <div class="switch-container" style="background: transparent; border: none; padding: 6px 0; margin-bottom: 0;">
            <div class="switch-label-container">
              <span class="switch-title">Embed Searchable Text (OCR)</span>
              <span class="switch-subtitle">Generates searchable text layers</span>
            </div>
            <label class="switch">
              <input type="checkbox" id="antigravity-ocr-toggle">
              <span class="slider"></span>
            </label>
          </div>
        </div>

      </div>
    </div>
  `;
  
  document.body.appendChild(panel);
  setupEventListeners();
  
  // Trigger initial copy-paste unlocking since checkbox is checked by default
  updateSelectionUnlock(true);
}

function removePanel() {
  const panel = document.getElementById('antigravity-pdf-panel');
  if (panel) panel.remove();
}

// 5. EVENT LISTENERS SETUP
function setupEventListeners() {
  const panel = document.getElementById('antigravity-pdf-panel');
  const closeBtn = document.getElementById('antigravity-close-btn');
  const minLogo = panel.querySelector('.min-logo');
  const accordionTrigger = document.getElementById('antigravity-accordion-trigger');
  const accordionContent = document.getElementById('antigravity-accordion-content');
  const accordionIcon = document.getElementById('antigravity-accordion-icon');
  const unlockToggle = document.getElementById('antigravity-unlock-toggle');
  const downloadBtn = document.getElementById('antigravity-download-btn');
  const qualitySlider = document.getElementById('antigravity-quality');
  const qualityValStr = document.getElementById('antigravity-quality-val');
  
  // Panel minimize/expand
  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    isPanelMinimized = true;
    panel.classList.add('minimized');
  });
  
  minLogo.addEventListener('click', () => {
    isPanelMinimized = false;
    panel.classList.remove('minimized');
  });
  
  // Accordion toggle
  accordionTrigger.addEventListener('click', () => {
    isAccordionOpen = !isAccordionOpen;
    if (isAccordionOpen) {
      accordionContent.classList.add('open');
      accordionIcon.style.transform = 'rotate(180deg)';
    } else {
      accordionContent.classList.remove('open');
      accordionIcon.style.transform = 'rotate(0deg)';
    }
  });
  
  // Quality Slider
  qualitySlider.addEventListener('input', (e) => {
    qualityValStr.textContent = `${e.target.value}%`;
  });
  
  // Unlock selector toggle
  unlockToggle.addEventListener('change', (e) => {
    updateSelectionUnlock(e.target.checked);
  });
  
  // Download button
  downloadBtn.addEventListener('click', () => {
    if (!isProcessing) {
      startPdfDownloadProcess();
    }
  });
}

function updateSelectionUnlock(shouldUnlock) {
  if (shouldUnlock) {
    document.body.classList.add('antigravity-unlocked');
  } else {
    document.body.classList.remove('antigravity-unlocked');
  }
}

// 6. PROCESSING CONTROLLER
async function startPdfDownloadProcess() {
  isProcessing = true;
  
  // UI Elements
  const downloadBtn = document.getElementById('antigravity-download-btn');
  const progressContainer = document.getElementById('antigravity-progress');
  const progressStep = document.getElementById('antigravity-progress-step');
  const progressPercent = document.getElementById('antigravity-progress-percent');
  const progressFill = document.getElementById('antigravity-progress-fill');
  const progressStatus = document.getElementById('antigravity-progress-status');
  
  // Inputs
  const pageRangeVal = document.getElementById('antigravity-page-range').value;
  const qualityVal = parseInt(document.getElementById('antigravity-quality').value, 10) / 100;
  const watermarkVal = document.getElementById('antigravity-watermark').value.trim();
  const ocrEnabled = document.getElementById('antigravity-ocr-toggle').checked;
  
  // Setup progress UI
  downloadBtn.disabled = true;
  progressContainer.style.display = 'block';
  updateProgress('Scanning...', 0, 'Detecting PDF document...');
  
  try {
    const container = findScrollContainer();
    if (!container) {
      throw new Error("Google Drive PDF container not found.");
    }
    
    // 1. Wait for page count and scroll height initialization (async layout handling)
    let pageHeight = 800;
    let pageGap = 20;
    let totalPages = 1;
    
    container.scrollTop = 0;
    let initRetries = 30; // 3.0 seconds max
    
    while (initRetries > 0) {
      const initialPages = getCandidatePagesInDOM(container);
      if (initialPages.length > 0) {
        initialPages.sort((a, b) => getElementAbsoluteTop(a, container) - getElementAbsoluteTop(b, container));
        const measuredHeight = initialPages[0].offsetHeight;
        if (measuredHeight > 100) {
          pageHeight = measuredHeight;
        }
        if (initialPages.length > 1) {
          const absTop0 = getElementAbsoluteTop(initialPages[0], container);
          const absTop1 = getElementAbsoluteTop(initialPages[1], container);
          const measuredGap = absTop1 - (absTop0 + pageHeight);
          if (measuredGap >= 0 && measuredGap < 500) {
            pageGap = measuredGap;
          }
        }
      }
      
      totalPages = getTotalPages(container, pageHeight, pageGap);
      if (totalPages > 1) {
        break; // Successfully detected multi-page count
      }
      await sleep(100);
      initRetries--;
    }
    
    console.log(`[Antigravity] Measured pageHeight: ${pageHeight}, pageGap: ${pageGap}, totalPages: ${totalPages}`);
    
    // 3. Parse target indices
    const targetIndices = parsePageRange(pageRangeVal, totalPages);
    if (targetIndices.length === 0) {
      throw new Error("Invalid page range specified.");
    }
    
    updateProgress('Capturing pages...', 5, `Targeting ${targetIndices.length} page(s)`);
    
    // Scroll and capture page data
    const capturedPages = {};
    const originalScrollTop = container.scrollTop;
    
    
    // Start at the top
    container.scrollTop = 0;
    await sleep(600); // Wait for page 1 to load
    
    let pageIndex = 0;
    let finished = false;
    
    while (!finished) {
      // 1. Determine current index at this scroll position
      const percentDone = Math.floor(5 + (pageIndex / totalPages) * 65);
      updateProgress('Capturing pages...', percentDone, `Loading page ${pageIndex + 1} of ${totalPages}...`);
      
      // 2. Find the page element closest to the current scroll position in the DOM
      let pageEl = null;
      let pagesInDom = getCandidatePagesInDOM(container);
      let minDiff = Infinity;
      for (let p of pagesInDom) {
        const absTop = getElementAbsoluteTop(p, container);
        const diff = Math.abs(absTop - container.scrollTop);
        if (diff < minDiff) {
          minDiff = diff;
          pageEl = p;
        }
      }
      
      // 3. If the page is in our target range, wait for it and capture it
      if (targetIndices.includes(pageIndex)) {
        let img = null;
        let canvas = null;
        let retries = 50; // 5 seconds max
        
        while (retries > 0) {
          if (!pageEl) {
            // Re-check DOM for the page element
            pagesInDom = getCandidatePagesInDOM(container);
            let subMinDiff = Infinity;
            for (let p of pagesInDom) {
              const absTop = getElementAbsoluteTop(p, container);
              const diff = Math.abs(absTop - container.scrollTop);
              if (diff < subMinDiff) {
                subMinDiff = diff;
                pageEl = p;
              }
            }
          }
          
          if (pageEl) {
            img = pageEl.querySelector('img');
            canvas = pageEl.querySelector('canvas');
            if (canvas) break;
            if (img && img.src && (img.src.startsWith('blob:') || img.src.includes('googleusercontent.com')) && img.complete && img.naturalWidth > 0) {
              break;
            }
          }
          await sleep(100);
          retries--;
        }
        
        if (canvas) {
          try {
            const dataUrl = canvas.toDataURL('image/jpeg', qualityVal);
            capturedPages[pageIndex] = {
              dataUrl: dataUrl,
              width: canvas.width,
              height: canvas.height
            };
          } catch (err) {
            console.error(`Failed capturing canvas for page ${pageIndex + 1}:`, err);
          }
        } else if (img && img.src) {
          try {
            const dataUrl = await getImgDataUrl(img, qualityVal);
            capturedPages[pageIndex] = {
              dataUrl: dataUrl,
              width: img.naturalWidth || img.width,
              height: img.naturalHeight || img.height
            };
          } catch (err) {
            console.error(`Failed capturing page ${pageIndex + 1}:`, err);
          }
        } else {
          console.warn(`Timeout waiting for page ${pageIndex + 1} to load.`);
        }
      }
      
      // 4. Find the next page's scroll top from DOM elements
      pagesInDom = getCandidatePagesInDOM(container);
      pagesInDom.sort((a, b) => getElementAbsoluteTop(a, container) - getElementAbsoluteTop(b, container));
      
      let nextScrollTop = null;
      for (let p of pagesInDom) {
        const absTop = getElementAbsoluteTop(p, container);
        if (absTop > container.scrollTop + 100) {
          nextScrollTop = absTop;
          break;
        }
      }
      
      // Fallback & Capping: If no next page element is found in DOM, or if it is too far, calculate mathematically
      const expectedStep = pageHeight + pageGap;
      const maxDistance = expectedStep * 1.3;
      if (nextScrollTop === null || (nextScrollTop - container.scrollTop) > maxDistance || (nextScrollTop - container.scrollTop) < 100) {
        nextScrollTop = container.scrollTop + expectedStep;
      }
      
      // 5. Scroll to the next position
      if (pageIndex < totalPages - 1) {
        // Enforce maximum scroll bounds
        const maxScrollTop = container.scrollHeight - container.clientHeight;
        container.scrollTop = Math.min(nextScrollTop, maxScrollTop);
        pageIndex++;
        await sleep(550); // Wait for virtualizer to render and mount
      } else {
        finished = true; // Reached the end
      }
    }
    
    // Reset original scroll position
    container.scrollTop = originalScrollTop;
    
    // Check if we captured anything
    const capturedIndices = Object.keys(capturedPages).map(Number).sort((a,b) => a-b);
    if (capturedIndices.length === 0) {
      throw new Error("Failed to capture page images. Please ensure the document is fully loaded in Chrome.");
    }
    
    // Compile PDF
    updateProgress('Compiling PDF...', 75, `Creating PDF copy with ${capturedIndices.length} page(s)...`);
    await sleep(200);
    
    // Load jsPDF
    const jsPDFLib = window.jspdf ? window.jspdf.jsPDF : window.jsPDF;
    if (!jsPDFLib) {
      throw new Error("jsPDF library was not loaded properly.");
    }
    
    // Initialize PDF
    // We base page dimensions on the first page we captured
    const firstIdx = capturedIndices[0];
    const firstPage = capturedPages[firstIdx];
    const pdf = new jsPDFLib({
      orientation: firstPage.width > firstPage.height ? 'l' : 'p',
      unit: 'px',
      format: [firstPage.width, firstPage.height]
    });
    
    // Add pages and extras (OCR, Watermark)
    for (let index = 0; index < capturedIndices.length; index++) {
      const idx = capturedIndices[index];
      const page = capturedPages[idx];
      const pdfWidth = page.width;
      const pdfHeight = page.height;
      
      // Page index is index inside target list
      if (index > 0) {
        pdf.addPage([pdfWidth, pdfHeight], pdfWidth > pdfHeight ? 'l' : 'p');
      }
      
      // Add the page image
      pdf.addImage(page.dataUrl, 'JPEG', 0, 0, pdfWidth, pdfHeight);
      
      // 1. Apply OCR if toggled
      if (ocrEnabled && window.Tesseract) {
        const ocrPercent = Math.floor(75 + (index / capturedIndices.length) * 20); // 75%-95% for OCR
        updateProgress('Running OCR...', ocrPercent, `Analyzing text on page ${idx + 1}...`);
        
        try {
          const ocrResult = await Tesseract.recognize(page.dataUrl, 'eng');
          const words = ocrResult.data.words || [];
          
          const scaleX = pdfWidth / page.width;
          const scaleY = pdfHeight / page.height;
          
          // Draw invisible text layer
          for (let word of words) {
            const x = word.bbox.x0 * scaleX;
            const y = word.bbox.y1 * scaleY; // jsPDF baseline is bottom
            const h = (word.bbox.y1 - word.bbox.y0) * scaleY;
            
            pdf.setFontSize(h);
            pdf.text(word.text, x, y, { renderingMode: 'neither' });
          }
        } catch (ocrErr) {
          console.error(`OCR failed on page ${idx + 1}:`, ocrErr);
        }
      }
      
      // 2. Add Watermark if specified
      if (watermarkVal) {
        pdf.saveGraphicsState(); // Save current state
        try {
          const gState = new pdf.GState({ opacity: 0.15 });
          pdf.setGState(gState);
        } catch (e) {
          pdf.setTextColor(210, 210, 210); // gray fallback
        }
        
        pdf.setTextColor(150, 150, 150);
        const fontSz = Math.min(pdfWidth, pdfHeight) / 10;
        pdf.setFontSize(fontSz);
        
        pdf.text(watermarkVal, pdfWidth / 2, pdfHeight / 2, {
          align: 'center',
          angle: 45
        });
        
        pdf.restoreGraphicsState(); // Restore original state
      }
    }
    
    // Save Document
    updateProgress('Downloading...', 98, 'Saving file output...');
    await sleep(200);
    
    // Get file name from page title or default
    let fileName = document.title || 'google-drive-pdf';
    fileName = fileName.replace(/ - Google Drive/i, '').trim();
    if (!fileName.toLowerCase().endsWith('.pdf')) {
      fileName += '.pdf';
    }
    
    pdf.save(fileName);
    
    updateProgress('Done!', 100, 'Successfully downloaded PDF!');
    showToast(`PDF downloaded successfully: ${fileName}`);
    
  } catch (err) {
    console.error(err);
    showToast(err.message || "An error occurred during compilation.", true);
    updateProgress('Error', 0, err.message || "Process failed.");
  } finally {
    isProcessing = false;
    downloadBtn.disabled = false;
    setTimeout(() => {
      progressContainer.style.display = 'none';
    }, 3000);
  }
  
  function updateProgress(step, percent, status) {
    progressStep.textContent = step;
    progressPercent.textContent = `${percent}%`;
    progressFill.style.width = `${percent}%`;
    progressStatus.textContent = status;
  }
}

// 7. TOAST NOTIFICATION SYSTEM
function showToast(message, isError = false) {
  const existing = document.getElementById('antigravity-toast');
  if (existing) existing.remove();
  
  const toast = document.createElement('div');
  toast.id = 'antigravity-toast';
  toast.className = `antigravity-toast ${isError ? 'error' : ''}`;
  
  const icon = isError ? 
    `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ef4444" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>` :
    `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`;
    
  toast.innerHTML = `${icon}<span>${message}</span>`;
  document.body.appendChild(toast);
  
  // Force a browser reflow to trigger animation
  toast.offsetHeight; 
  toast.classList.add('show');
  
  setTimeout(() => {
    toast.classList.remove('show');
    setTimeout(() => toast.remove(), 300);
  }, 4500);
}

// 8. WATCHER LOGIC FOR REAL-TIME ATTACHMENT
let panelCheckInterval = null;

function runWatcher() {
  const container = findScrollContainer();
  const panel = document.getElementById('antigravity-pdf-panel');
  
  if (container) {
    if (!panel) {
      injectPanel();
    }
  } else {
    if (panel) {
      removePanel();
    }
  }
}

// Start watching the page DOM
if (panelCheckInterval) clearInterval(panelCheckInterval);
panelCheckInterval = setInterval(runWatcher, 1200);

console.log("Antigravity Drive PDF Utility Content Script Initialized.");
