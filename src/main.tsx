import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import './tema-escuro.css';
import { iniciarTema } from './lib/tema';
import { ativarRotulosDeTabelas } from './lib/tabelasResponsivas';

iniciarTema();
ativarRotulosDeTabelas();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
