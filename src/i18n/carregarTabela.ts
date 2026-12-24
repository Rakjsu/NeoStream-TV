import type { Language, Tabela } from './index';

/**
 * Build web e `npm run dev`: cada idioma é um chunk do Vite. Na TV o pacote é um
 * arquivo só (IIFE) e este módulo é trocado por carregarTabela.tizen.ts, pelo
 * plugin scripts/idiomas-separados.mjs.
 */
export function carregarTabela(idioma: Exclude<Language, 'pt'>): Promise<Tabela> {
    switch (idioma) {
        case 'en': return import('./en').then(m => m.en);
        case 'es': return import('./es').then(m => m.es);
        case 'de': return import('./de').then(m => m.de);
    }
}
