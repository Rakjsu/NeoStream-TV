import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './theme.css'
import App from './App.tsx'
import { AppErrorBoundary } from './components/AppErrorBoundary'
import { AvisaQueSubiu } from './components/AvisaQueSubiu'
import { preconnectProvider } from './services/preconnect'
import { carregarIdioma, getLanguage } from './i18n'

// Antes do render: a conexão com o provedor sobe em paralelo com o resto
preconnectProvider()

function pintar() {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <AppErrorBoundary>
        <AvisaQueSubiu>
          <App />
        </AvisaQueSubiu>
      </AppErrorBoundary>
    </StrictMode>,
  )
}

// Fora do português a tabela vem de um arquivo à parte: pinta quando ela chega,
// para a primeira tela já sair no idioma certo. Se não vier, segue em português.
if (getLanguage() === 'pt') pintar()
else carregarIdioma(getLanguage()).then(() => {
  window.dispatchEvent(new Event('neostream-lang-change'))
  pintar()
}, pintar)
