// Full-screen reader for Markdown and plain-text files, like an editor's Markdown preview: one
// readable column on a light page. Loaded only when such a file is opened (React.lazy in Board.jsx).
// The HTML comes cleaned from markdown.js (text.js, useTextHtml).
import { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './icons.jsx';
import { fileUrl } from './pdf.js';
import { TEXT_MAX, useTextHtml } from './text.js';
import { formatBytes } from './Menu.jsx';

// at: where to start, as a fraction of the whole (from the reader inside the card).
export default function TextReader({ file, at = 0, onClose }) {
  const { html, error, big } = useTextHtml(file);
  const scroller = useRef(null);
  const name = file.name || 'Document';

  useEffect(() => {
    const down = (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', down, true);
    return () => window.removeEventListener('keydown', down, true);
  }, [onClose]);

  // Focused, so the arrow keys, Page Down and Space scroll it straight away.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!html || !el) return;
    if (at > 0) el.scrollTop = at * (el.scrollHeight - el.clientHeight);
    el.focus({ preventScroll: true });
  }, [html]); // eslint-disable-line react-hooks/exhaustive-deps

  const download = (
    <a className="text-btn" href={fileUrl(file.id)} download={name} target="_blank" rel="noopener noreferrer" aria-label="Download" data-tip="Download">
      <Icon name="download" size={19} />
    </a>
  );
  return createPortal(
    <div className="text-reader" role="dialog" aria-label={name} onPointerDown={(e) => e.stopPropagation()} onContextMenu={(e) => e.stopPropagation()}>
      <header className="text-bar">
        <button className="text-btn" onClick={onClose} aria-label="Close" data-tip="Close (Esc)">
          <Icon name="x" size={20} />
        </button>
        <div className="text-title" title={name}>
          {name}
        </div>
        {download}
      </header>
      <div className="text-scroll" ref={scroller} tabIndex={-1}>
        {big ? (
          <TooBig file={file} />
        ) : error ? (
          <div className="text-msg">
            This file can&apos;t be shown{error.message ? `: ${error.message}` : ''}.{' '}
            <a href={fileUrl(file.id)} download={name} target="_blank" rel="noopener noreferrer">
              Download it
            </a>
          </div>
        ) : html == null ? (
          <div className="text-msg" role="status">
            <span className="pdf-spin text-spin" aria-hidden="true" />
            Opening…
          </div>
        ) : (
          <article className="text-paper md-doc" dangerouslySetInnerHTML={{ __html: html }} />
        )}
      </div>
    </div>,
    document.body
  );
}

export function TooBig({ file }) {
  return (
    <div className="text-msg">
      This file is too big to show here ({formatBytes(file.size)}; up to {formatBytes(TEXT_MAX)}).{' '}
      <a href={fileUrl(file.id)} download={file.name || 'file'} target="_blank" rel="noopener noreferrer">
        Download it
      </a>
    </div>
  );
}
