import { createRoot } from 'react-dom/client';
import './styles.css';
import { App } from './App.tsx';

const root = document.getElementById('root');
if (!root) throw new Error('Missing admin root element');
createRoot(root).render(<App />);
