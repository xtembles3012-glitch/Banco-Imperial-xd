import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';

export type UiMode = 'bank_v3' | 'bios_classic';

export const UI_MODE_STORAGE_KEY = 'imperial_ui_mode_v3';
export const DEFAULT_UI_MODE: UiMode = 'bank_v3';

export function isValidUiMode(value: unknown): value is UiMode {
  return value === 'bank_v3' || value === 'bios_classic';
}

export function getCachedUiMode(): UiMode {
  if (typeof window === 'undefined') return DEFAULT_UI_MODE;
  try {
    const raw = window.localStorage.getItem(UI_MODE_STORAGE_KEY);
    if (isValidUiMode(raw)) return raw;
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_UI_MODE;
}

export function applyUiModeToDocument(mode: UiMode): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-ui-mode', mode);
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.setAttribute(
      'content',
      mode === 'bank_v3' ? '#0b2545' : '#000070',
    );
  }
  try {
    window.localStorage.setItem(UI_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore storage quota errors
  }
}

export function subscribeGlobalUiMode(
  onChange: (mode: UiMode) => void,
): () => void {
  const ref = doc(db, 'appSettings', 'ui');
  return onSnapshot(
    ref,
    (snap) => {
      if (snap.exists()) {
        const data = snap.data();
        if (isValidUiMode(data.uiMode)) {
          applyUiModeToDocument(data.uiMode);
          onChange(data.uiMode);
          return;
        }
      }
      // No document yet -> default to new v3.0.0 banking interface
      applyUiModeToDocument(DEFAULT_UI_MODE);
      onChange(DEFAULT_UI_MODE);
    },
    () => {
      // Offline / restricted fallback keeps cached preference without crashing UI
      onChange(getCachedUiMode());
    },
  );
}

export async function setGlobalUiMode(
  mode: UiMode,
  adminUid: string,
): Promise<void> {
  const path = 'appSettings/ui';
  try {
    await setDoc(doc(db, 'appSettings', 'ui'), {
      uiMode: mode,
      updatedBy: adminUid,
      updatedAt: serverTimestamp(),
    });
    applyUiModeToDocument(mode);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
    throw err;
  }
}
