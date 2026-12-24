// O que Filmes e Séries faziam igual na grade de capas e tinham escrito duas
// vezes (item 88): quantas colunas, o que cada seta faz, o pulo do CH± e a
// rolagem até o card focado. O que diverge (nomes, barra A-Z, cabeçalho) fica
// em cada página.

import { useEffect, type RefObject } from 'react';

/** Colunas da grade de capas: o CSS lê esta constante pela variável --ns-colunas-grade. */
export const COLUNAS_DOS_POSTERES = 6;

/** Fileiras que o CH+/CH− pulam. */
const FILEIRAS_POR_PAGINA = 3;

export type Direcao = 'up' | 'down' | 'left' | 'right';

/** O que uma seta faz com o foco da grade. */
export type SetaNaGrade =
    | { tipo: 'foco'; mover: (anterior: number) => number }
    | { tipo: 'cabecalho' }
    | { tipo: 'sidebar' }
    | { tipo: 'barra' };

/**
 * `indice` é o foco como a página o guarda; `indiceSeguro` já é limitado ao
 * fim da lista (a lista encolhe sem passar pelo foco). `haBarra`: a barra A-Z
 * está na tela e recebe o → da última coluna.
 */
export function setaNaGrade(
    direcao: Direcao, indice: number, indiceSeguro: number, total: number, haBarra: boolean,
): SetaNaGrade {
    const cols = COLUNAS_DOS_POSTERES;
    const coluna = indice % cols;
    // Lista ainda carregando (total 0): fica no primeiro, não em -1
    const ate = (i: number) => Math.max(0, Math.min(total - 1, i));
    if (direcao === 'up') {
        return indice < cols ? { tipo: 'cabecalho' } : { tipo: 'foco', mover: p => Math.max(0, p - cols) };
    }
    // A janela da grade segue o foco sozinha (useJanelaDaGrade)
    if (direcao === 'down') return { tipo: 'foco', mover: p => ate(p + cols) };
    if (direcao === 'left') {
        return coluna === 0 ? { tipo: 'sidebar' } : { tipo: 'foco', mover: p => Math.max(0, p - 1) };
    }
    // Último card da fileira + barra A-Z visível → entra na barra. Fileira
    // incompleta (letra com 1 a 5 títulos, ou a última da lista) não tem a
    // última coluna: o último item da lista também vale, senão a barra ficava
    // na tela sem caminho até ela.
    const fimDaFileira = coluna === cols - 1 || indiceSeguro === total - 1;
    if (fimDaFileira && haBarra) return { tipo: 'barra' };
    return { tipo: 'foco', mover: p => ate(p + 1) };
}

/** Destino do CH+/CH−: três fileiras para cima ou para baixo, parando nas pontas. */
export function paginaDaGrade(direcao: 'up' | 'down', indiceSeguro: number, total: number): number {
    const passo = COLUNAS_DOS_POSTERES * FILEIRAS_POR_PAGINA;
    return direcao === 'up' ? Math.max(0, indiceSeguro - passo) : Math.max(0, Math.min(total - 1, indiceSeguro + passo));
}

/**
 * Rola a grade até o card focado quando o D-pad o leva para fora da tela.
 * `gatilho` é o foco como a página o guarda: re-roda a cada passo.
 */
export function useRolarAoFoco(
    rolagemRef: RefObject<HTMLElement | null>, seletor: string, ativo: boolean, indiceSeguro: number, gatilho: number,
): void {
    useEffect(() => {
        if (!ativo) return;
        const container = rolagemRef.current;
        const focusedItem = container?.querySelector(seletor) as HTMLElement | null;
        if (!container || !focusedItem) return;
        // 1ª fileira: volta a rolagem ao zero, onde sobram os 30px de
        // respiro do topo. Pelo cálculo abaixo o card parava uns px
        // abaixo disso e o anel de foco perdia 1px no alto.
        if (indiceSeguro < COLUNAS_DOS_POSTERES) {
            container.scrollTop = 0;
            return;
        }
        const containerRect = container.getBoundingClientRect();
        const itemRect = focusedItem.getBoundingClientRect();
        // getBoundingClientRect já vem com o zoom do texto; scrollTop não
        const escala = containerRect.height / container.offsetHeight || 1;

        if (itemRect.bottom > containerRect.bottom) {
            // O card está abaixo da área visível
            container.scrollTop += (itemRect.bottom - containerRect.bottom) / escala + 28;
        } else if (itemRect.top < containerRect.top) {
            // O card está acima da área visível
            container.scrollTop -= (containerRect.top - itemRect.top) / escala + 28;
        }
    }, [rolagemRef, seletor, ativo, indiceSeguro, gatilho]);
}
