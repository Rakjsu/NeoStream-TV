import type { Language, Tabela } from './index';

declare global {
    interface Window {
        /** Onde assets/idioma-<sigla>.js deixa a tabela (scripts/idiomas-separados.mjs). */
        __NEOSTREAM_TEXTOS__?: Partial<Record<Language, Tabela>>;
    }
}

/**
 * TV: a tabela é um <script> comum ao lado do index.js. O tizen/index.html já
 * pede o do idioma salvo antes do app, então no boot ela costuma estar pronta.
 */
export function carregarTabela(idioma: Exclude<Language, 'pt'>): Promise<Tabela> {
    const pronta = () => window.__NEOSTREAM_TEXTOS__?.[idioma];
    return new Promise((resolve, reject) => {
        const jaVeio = pronta();
        if (jaVeio) { resolve(jaVeio); return; }
        const script = document.createElement('script');
        script.src = `./assets/idioma-${idioma}.js`;
        const falhou = () => reject(new Error(`idioma-${idioma}.js não carregou`));
        script.onload = () => { const tabela = pronta(); if (tabela) resolve(tabela); else falhou(); };
        script.onerror = falhou;
        document.head.appendChild(script);
    });
}
