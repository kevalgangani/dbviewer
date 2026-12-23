import '@mantine/core/styles.css';
import '@mantine/notifications/styles.css';
import 'pdfjs-dist/web/pdf_viewer.css';
import './styles.css';
import './features/pdfViewer/pdfViewer.css';
import { setNonce } from 'get-nonce';
import { createRoot } from 'react-dom/client';
import { PdfViewerView } from './features/pdfViewer/PdfViewerView';
import { AppProvider } from './theme';

// Mantine's scroll lock (used by Modal and Drawer) injects a <style> tag; it must carry the CSP nonce.
setNonce(document.body.dataset.nonce ?? '');

createRoot(document.getElementById('root')!).render(
  <AppProvider>
    <PdfViewerView />
  </AppProvider>,
);
