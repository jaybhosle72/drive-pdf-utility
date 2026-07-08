# Antigravity Drive PDF Utility

A high-performance Google Chrome extension that lets you capture and download full-length PDF documents directly from the Google Drive viewer in one click. 

By leveraging a custom **snap-guided DOM crawler**, it solves the common issue where virtualized list rendering (lazy-loading/element recycling) in Google Drive causes standard downloaders to only capture the first and last pages.

---

## 🔓 Bypass Download & Print Restrictions

Google Drive allows file owners to disable downloading, printing, and copying for viewers. When these options are restricted, standard PDF down loaders and browser print functions fail.

This utility **bypasses these restrictions** entirely. Because your browser must render the document pages visually to display them on your screen, this extension captures the raw visual canvas/image buffers directly from Chrome's memory layout and reconstructs them into a high-quality, fully assembled local PDF.

---

## 🚀 Key Features

*   **Snap-Guided Page Crawler**: Sequentially scrolls through the document by calculating precise layout coordinates relative to the scroll container. Snap adjustments reset scroll drift to `0` at each step, preventing page skipping.
*   **100% Client-Side**: Operates entirely in the browser using the active user session. No Google API keys or OAuth authentication required.
*   **Compression Control**: Customize the JPEG quality/resolution slider to balance file size and visual clarity.
*   **Progress Tracking**: Visual status bar showing scroll progress and estimated completion time in real-time.
*   **Page Range Selection**: Download the entire document or specify a custom page range (e.g., `1-5, 10, 15-20`).

---

## 🛠️ Installation Guide

1.  **Clone or Download** this repository to your local machine.
2.  Open **Google Chrome** and navigate to `chrome://extensions/`.
3.  Enable **Developer mode** by toggling the switch in the top-right corner.
4.  Click the **Load unpacked** button in the top-left.
5.  Select the `drive-pdf-utility` folder from your file explorer.
6.  The extension is now installed and ready to run!

---

## 📖 How to Use

1.  Open any PDF document on **Google Drive** (via a preview link or file view).
2.  A custom **Antigravity PDF Utility** control panel will slide out from the right side of the page.
3.  Choose your preferred **image quality** and enter the **page range** you wish to download.
4.  Click **Download PDF Copy**.
5.  Sit back as the crawler automatically scrolls through the document, renders every virtualized page element, compiles them using `jsPDF`, and triggers a browser download.

---

## ⚙️ Technical Mechanics

Google Drive uses virtualized scrolling to manage memory for large documents. Elements outside the viewport are unmounted, and their DOM containers are dynamically recycled. 

This utility overrides this behavior by:
1.  **Strict Page Counting**: Using a sequential loop counter instead of scroll math estimation, ensuring that page $N$ is always mapped to sequence index $N$.
2.  **Element Translation Mapping**: Finding page wrappers using absolute bounding rect coordinate calculations (`p.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop`), bypassing nested absolute parent offsets (`offsetTop` issues).
3.  **Scroll Jump Capping**: Restricting scrolling steps to a maximum distance (`1.3 * expectedStep`) to prevent jumping over unloaded virtualized elements.
