import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App.tsx';
import './shared/taste.css';
import './styles.css';
import './features/positions/stock-cost.css';
import './features/chat/discussion.css';

const root = document.getElementById('root');
if (!root) throw new Error('The application root is missing.');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
