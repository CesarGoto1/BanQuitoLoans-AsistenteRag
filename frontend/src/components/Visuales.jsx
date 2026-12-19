import React, { useEffect, useRef } from "react";
export function Icono({ name, ...props }) {
  const paths = {
    send: "m4 4 16 8-16 8 3-8-3-8Zm3 8h13",
    close: "m6 6 12 12M6 18 18 6",
    minus: "M5 12h14",
    search: "m16 16 4 4M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z",
    upload: "M12 16V3m-5 5 5-5 5 5M4 15v6h16v-6",
    file: "M14 2H5v20h14V7l-5-5Zm0 0v6h5M8 12h8m-8 4h6",
    eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Zm13 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
    refresh: "M20 9a8 8 0 1 0 0 6M20 3v6h-6",
    trash: "M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7",
    power: "M12 2v10M7 5a9 9 0 1 0 10 0",
    arrow: "M4 12h16m-6-6 6 6-6 6",
    chevron: "m9 5 7 7-7 7",
    check: "m5 12 4 4L19 6",
    shield: "M12 2 3 6v6c0 6 9 10 9 10s9-4 9-10V6l-9-4Zm-4 10 3 3 5-6",
    logout: "M9 3H3v18h6m6-15 6 6-6 6m-7-6h13",
  };
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      <path d={paths[name] || paths.file} />
    </svg>
  );
}
export function Robot({ className = "" }) {
  return (
    <svg className={className} viewBox="0 0 64 64" aria-hidden="true" fill="none">
      <path d="M32 12V7" stroke="#ffd344" strokeWidth="3" strokeLinecap="round" />
      <circle cx="32" cy="6" r="3" fill="#ffd344" />
      <path d="M12 29H8v12h5m39-12h4v12h-5" stroke="#a7d4ef" strokeWidth="4" strokeLinecap="round" />
      <rect x="12" y="15" width="40" height="36" rx="14" fill="#fff" />
      <rect x="18" y="23" width="28" height="18" rx="8" fill="#01304f" />
      <path d="M24 32v-3m16 3v-3" stroke="#ffd344" strokeWidth="3.5" strokeLinecap="round" />
      <path d="M28 35q4 4 8 0" stroke="#a7d4ef" strokeWidth="2" strokeLinecap="round" />
      <path d="m23 51-2 6m20-6 2 6" stroke="#fff" strokeWidth="4" strokeLinecap="round" />
      <path d="M26 46h12" stroke="#035f99" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
export function Marca({ light = false }) {
  return (
    <span className={`bq-brand${light ? " is-light" : ""}`}>
      <span className="bq-brand-sign" aria-hidden="true">
        B<span>Q</span>
      </span>
      <span>BanQuito</span>
    </span>
  );
}
export function Modal({ title, children, onClose, wide = false, error }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    const previous = document.activeElement;
    el.showModal();
    return () => {
      el.close();
      if (previous?.isConnected) previous.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={`bq-ui bq-dialog${wide ? " is-wide" : ""}`}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <header className="bq-dialog-head">
        <h2>{title}</h2>
        <button type="button" className="bq-icon-button" onClick={onClose} aria-label="Cerrar ventana">
          <Icono name="close" />
        </button>
      </header>
      <div className="bq-dialog-body">
        {error && (
          <div className="bq-alert is-error" role="alert">
            {error}
          </div>
        )}
        {children}
      </div>
    </dialog>
  );
}
