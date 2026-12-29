import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { SecurityEntryGate } from './components/SecurityEntryGate.tsx';
import { AppUpdatePrompt } from './components/AppUpdatePrompt.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <AppUpdatePrompt />
    <SecurityEntryGate />
  </ErrorBoundary>,
);
