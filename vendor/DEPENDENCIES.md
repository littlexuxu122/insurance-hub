# Local recognition dependencies

- pdfjs-dist 6.5.438 (Mozilla PDF.js), Apache-2.0, legacy browser build. Includes bundled CMaps, standard fonts and wasm assets with their original license files.
- tesseract.js 7.0.0 and tesseract.js-core 7.0.0, Apache-2.0. Only LSTM browser engines are bundled.
- @tesseract.js-data/chi_sim and @tesseract.js-data/eng 1.0.0, Apache-2.0, best_int language data.

The reader explicitly sets worker, core and language paths to this site's local assets. Document images are processed in a browser worker, not sent to an OCR service. No analytics or external CDN scripts are used.
