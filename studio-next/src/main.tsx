import { createRoot } from 'react-dom/client';
import './styles.css';
import { App } from './App';
import { installLogCapture } from './lib/log';

installLogCapture();

createRoot(document.getElementById('root')!).render(<App />);
