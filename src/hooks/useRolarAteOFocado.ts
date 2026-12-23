// Minha Lista e Favoritos são páginas que crescem com a quantidade de itens, e
// quem rola é o DOCUMENTO (não há contêiner com overflow). O D-pad só troca o
// índice focado — useTVNavigation dá preventDefault nas setas, então o
// navegador não rola sozinho — e da 2ª fileira em diante o card focado ficava
// fora da tela, com OK e 🔴 agindo num título que ninguém via.

import { useEffect, type RefObject } from 'react';

/** Zera a rolagem do documento sem `window.scrollTo`, que o jsdom só finge. */
function irParaOTopo(): void {
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
}

interface Opcoes {
    /** O foco está na grade (e não nas abas)? */
    naGrade: boolean;
    /** Índice do card focado, já dentro do range. */
    indice: number;
    colunas: number;
    /** Muda quando a grade troca de conteúdo (aba, lista, tamanho). */
    chave: string | number;
}

/**
 * Leva o card focado ao meio da tela. 'center' e não 'nearest': a barra de
 * dicas é fixa no rodapé e cobriria um card encostado embaixo, e o Chromium
 * 69 não tem `scroll-margin` para dar folga. A primeira fileira e as abas
 * voltam ao topo, onde estão o título e as abas. A rolagem não vaza: a tela
 * entra e sai do topo, senão a seguinte abria cortada.
 */
export function useRolarAteOFocado(grade: RefObject<HTMLElement | null>, opcoes: Opcoes): void {
    const { naGrade, indice, colunas, chave } = opcoes;

    useEffect(() => {
        irParaOTopo();
        return irParaOTopo;
    }, []);

    useEffect(() => {
        if (!naGrade || indice < colunas) {
            irParaOTopo();
            return;
        }
        const card = grade.current?.children[indice] as HTMLElement | undefined;
        if (card && typeof card.scrollIntoView === 'function') card.scrollIntoView({ block: 'center' });
    }, [grade, naGrade, indice, colunas, chave]);
}
