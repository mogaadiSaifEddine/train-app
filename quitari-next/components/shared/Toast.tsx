'use client';

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { dirFor, translate, type Lang } from '@/lib/i18n';

export type ToastKind = 'info' | 'error';
type ToastItem = { id: number; message: string; kind: ToastKind };
type ToastApi = { show: (message: string, kind?: ToastKind) => void };

export const TOAST_DURATION_MS = 4000;

const ToastContext = createContext<ToastApi | null>(null);

/** Provides show(message, kind) for in-app notices. Browser dialogs are never used. */
export function ToastProvider({ children, lang = 'ar' }: { children: ReactNode; lang?: Lang }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setItems((list) => list.filter((item) => item.id !== id));
  }, []);

  const show = useCallback(
    (message: string, kind: ToastKind = 'info') => {
      const id = nextId.current++;
      setItems((list) => [...list, { id, message, kind }]);
      window.setTimeout(() => dismiss(id), TOAST_DURATION_MS);
    },
    [dismiss],
  );

  const api = useMemo<ToastApi>(() => ({ show }), [show]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="toast-region" dir={dirFor(lang)} aria-live="polite">
        {items.map((item) => (
          <div
            key={item.id}
            role={item.kind === 'error' ? 'alert' : 'status'}
            className={`toast toast--${item.kind}`}
          >
            <span className="toast__text">
              <span className="visually-hidden">
                {translate(lang, item.kind === 'error' ? 'shared.toast.error' : 'shared.toast.info')}:{' '}
              </span>
              {item.message}
            </span>
            <button
              type="button"
              className="toast__close"
              aria-label={translate(lang, 'shared.toast.close')}
              onClick={() => dismiss(item.id)}
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (!api) throw new Error('useToast must be used inside ToastProvider');
  return api;
}
