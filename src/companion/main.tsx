import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../design/tokens.css';
import { Companion } from './Companion';
import { startCompanion } from './start';

startCompanion();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Companion />
  </StrictMode>,
);
