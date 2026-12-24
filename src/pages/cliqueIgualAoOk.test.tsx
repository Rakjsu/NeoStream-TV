// @vitest-environment jsdom
//
// T038 — o clique e o OK eram dois comportamentos no MESMO card.
//
// Cada card da Home e da Minha Lista tem dois caminhos: o OK do controle (a
// tecla, pelo useTVNavigation) e o clique (o ponteiro do controle, o mouse no
// navegador de desenvolvimento). Os consertos foram entrando no caminho da
// tecla e o do clique ficou pra trás:
//  - Home: o OK num card de Top 10, Novos Episódios, Recomendados, Séries
//    Recentes ou Filmes Recentes abre a ficha do título; o clique mandava pra
//    página Filmes/Séries inteira, no topo, sem o título — exatamente o
//    defeito que o OK já tinha deixado pra trás;
//  - Minha Lista: o OK no "Limpar Tudo" arma e só o segundo apaga; o clique
//    apagava a lista inteira de uma vez. E o 🗑️ do card, numa lista nomeada,
//    tirava o título da lista PADRÃO (que nem estava na tela), enquanto o 🔴
//    tira da lista aberta (T134).
//
// O teste é de PARIDADE: parte do mesmo estado, ativa o mesmo card uma vez
// pela tecla e uma vez pelo clique, e exige o mesmo resultado. A Home e a
// Minha Lista são as de verdade; só a ficha e os players são trocados por
// falsos que mostram o que receberam.

import { describe, it, expect, beforeEach, afterEach, vi, type Mock } from 'vitest';
import { render, cleanup, act, waitFor } from '@testing-library/react';
import type { Series, VODStream } from '../types';
import { installFakeStorage } from '../testing/fakeStorage';
import { api } from '../services/api';
import { storage } from '../services/storage';
import { usageStats } from '../services/usageStats';
import { newEpisodes } from '../services/catalogExtras';
import { listsService } from '../services/listsService';
import { Home } from './Home';
import { MyList } from './MyList';

// A Home e a Minha Lista só usam o `ContentDetailModal` deste módulo
vi.mock('../components/ContentDetailModal', () => ({
    ContentDetailModal: ({ contentType, contentData, onClose }: {
        contentType: 'series' | 'movie';
        contentData: { name: string };
        onClose: () => void;
    }) => (
        <div className="ficha-falsa" data-tipo={contentType} data-titulo={contentData.name}>
            <button className="ficha-falsa-fechar" onClick={onClose}>fechar</button>
        </div>
    ),
}));
// ...só o `MoviePlayer` deste
vi.mock('../components/MoviePlayer', () => ({
    MoviePlayer: ({ title }: { title: string }) => <div className="player-falso">{title}</div>,
}));
// ...e só o `SeriesQueuePlayer` deste
vi.mock('../components/SeriesQueuePlayer', () => ({
    SeriesQueuePlayer: () => <div className="player-falso">série</div>,
}));

/** Dispara uma tecla como a TV dispara (keyCode; o `key` vem vazio no Tizen). */
function tecla(keyCode: number): void {
    act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: '', keyCode, bubbles: true, cancelable: true }));
    });
}
const ESQUERDA = 37;
const CIMA = 38;
const DIREITA = 39;
const BAIXO = 40;
const OK = 13;
const VERMELHO = 403;

function clicar(alvo: Element): void {
    act(() => { (alvo as HTMLElement).click(); });
}

beforeEach(() => {
    installFakeStorage();
    // jsdom não implementa scrollIntoView, e as fileiras rolam com o foco
    Element.prototype.scrollIntoView = function () { /* jsdom */ };
});

afterEach(async () => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
    // A carga pendente da Home termina aqui, e não no teste seguinte (PR #92)
    await new Promise(r => setTimeout(r, 0));
});

// ---- Home ----------------------------------------------------------------

const FILME = {
    stream_id: 10, name: 'Filme Visto', stream_icon: 'filme.jpg', cover: '', category_id: '1',
    added: '1700000000', container_extension: 'mp4', rating_5based: 4,
} as unknown as VODStream;

const SERIE = {
    series_id: 77, name: 'Série Seguida', cover: 'serie.jpg', category_id: '1',
    last_modified: '1700000000', plot: '', genre: '', rating: '', release_date: '',
} as unknown as Series;

/** Fileiras em que o OK abre a ficha do título do card. */
const FILEIRAS = ['top10', 'newepisodes', 'recommendations', 'series', 'movies'] as const;

const cardsDa = (fileira: string) =>
    Array.from(document.querySelectorAll(`#home-${fileira} .content-card`));
const tituloDo = (card: Element) => card.querySelector('.card-title')?.textContent?.trim() ?? '';

/** O único elemento com o foco do D-pad na Home. */
function focadoNaHome(): Element {
    const focados = document.querySelectorAll('.tv-focused');
    if (focados.length !== 1) throw new Error(`esperava 1 elemento com foco, achei ${focados.length}`);
    return focados[0];
}

/**
 * Leva o foco do D-pad até `alvo` pelas setas, como o controle faz: ↓/↑ até a
 * fileira, →/← dentro dela. Espera a CONDIÇÃO (o foco no alvo), não um número
 * fixo de toques — e falha alto se o foco não convergir.
 */
function focarNaHome(alvo: Element): void {
    const trilha: string[] = [];
    for (;;) {
        const atual = focadoNaHome();
        if (atual === alvo) return;
        trilha.push(atual.textContent?.trim().slice(0, 20) ?? '?');
        if (trilha.length > 40) throw new Error(`o foco não chegou em "${tituloDo(alvo)}": ${trilha.join(' | ')}`);
        if (atual.parentElement === alvo.parentElement) {
            const irmaos = Array.from(alvo.parentElement!.children);
            tecla(irmaos.indexOf(atual) < irmaos.indexOf(alvo) ? DIREITA : ESQUERDA);
        } else {
            const depois = (atual.compareDocumentPosition(alvo) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
            tecla(depois ? BAIXO : CIMA);
        }
    }
}

/** Baseline de antes da ativação: a série volta a ter episódio novo. */
const BASELINE_ANTIGO = '1600000000';
const novidadeDaSerie = () => newEpisodes.has(String(SERIE.series_id), SERIE.last_modified);

/** Devolve o selo de "novo" à série, pra cada caminho partir do mesmo estado. */
function desverNovidade(): void {
    newEpisodes.markSeen(String(SERIE.series_id), BASELINE_ANTIGO);
    expect(novidadeDaSerie()).toBe(true);
}

/** O que a ativação produziu: a ficha aberta, as páginas pedidas e o selo. */
function resultadoDaHome(navegou: Mock) {
    const ficha = document.querySelector('.ficha-falsa');
    return {
        ficha: ficha ? `${ficha.getAttribute('data-tipo')}: ${ficha.getAttribute('data-titulo')}` : null,
        paginas: navegou.mock.calls.map(chamada => chamada[0]),
        // Abrir a ficha da série, por qualquer fileira, tira o selo
        novidade: novidadeDaSerie(),
    };
}

/** Fecha a ficha, se abriu, e volta ao estado de antes da ativação. */
function fecharFicha(): void {
    const fechar = document.querySelector('.ficha-falsa .ficha-falsa-fechar');
    if (fechar) clicar(fechar);
    expect(document.querySelector('.ficha-falsa')).toBeNull();
}

describe('Home — clicar num card faz o mesmo que o OK', () => {
    beforeEach(() => {
        vi.spyOn(api, 'getLiveStreams').mockResolvedValue([]);
        vi.spyOn(api, 'getVODStreams').mockResolvedValue([FILME]);
        vi.spyOn(api, 'getSeries').mockResolvedValue([SERIE]);
        // Top 10: o filme tem tempo assistido
        usageStats.record('movie', FILME.name, 600);
        // Novos Episódios: a série é seguida (favorita) e mudou desde a última visita
        storage.addFavorite({ id: String(SERIE.series_id), type: 'series', title: SERIE.name });
        newEpisodes.seed([{ seriesId: String(SERIE.series_id), lastModified: BASELINE_ANTIGO }]);
    });

    it('Top 10, Novos Episódios, Recomendados, Séries e Filmes: o clique abre a MESMA ficha que o OK', async () => {
        const navegou = vi.fn();
        render(<Home onNavigate={navegou} onRequestExit={() => {}} onCancelExit={() => {}} />);
        // Condição final: todas as fileiras deste teste na tela
        await waitFor(() => {
            for (const fileira of FILEIRAS) expect(cardsDa(fileira).length).toBeGreaterThan(0);
        });

        for (const fileira of FILEIRAS) {
            for (let i = 0; i < cardsDa(fileira).length; i++) {
                const titulo = tituloDo(cardsDa(fileira)[i]);

                // Pela tecla
                focarNaHome(cardsDa(fileira)[i]);
                desverNovidade();
                navegou.mockClear();
                tecla(OK);
                const pelaTecla = resultadoDaHome(navegou);
                fecharFicha();

                // Pelo clique, no mesmo card
                desverNovidade();
                navegou.mockClear();
                clicar(cardsDa(fileira)[i]);
                const peloClique = resultadoDaHome(navegou);
                fecharFicha();

                // O OK abre a ficha do título e, sendo ele a série seguida, tira
                // o selo por QUALQUER fileira (senão a paridade valeria com os
                // dois errados)
                expect(pelaTecla.ficha, `OK em ${fileira}[${i}]`).toContain(titulo);
                expect(pelaTecla.novidade, `selo depois do OK em ${fileira}[${i}]`).toBe(titulo !== SERIE.name);
                expect({ fileira, i, ...peloClique }).toEqual({ fileira, i, ...pelaTecla });
            }
        }
    });
});

// ---- Minha Lista ---------------------------------------------------------

const focadoNoCabecalho = (): Element | null =>
    document.querySelector('.mylist-header .tv-focused, .tabs-container .tv-focused');
const botaoLimpar = () => document.querySelector('.mylist-header .clear-btn');

/** Anda com → pelo cabeçalho até o foco parar (o último slot). */
function irAoUltimoSlot(): void {
    for (let passos = 0; ; passos++) {
        const antes = focadoNoCabecalho();
        if (!antes) throw new Error('nenhum slot do cabeçalho com foco');
        if (passos > 40) throw new Error('o → nunca parou');
        tecla(DIREITA);
        if (focadoNoCabecalho() === antes) return;
    }
}

/** Anda com → até a aba cujo texto contém `nome`; falha alto se não existir. */
function focarAba(nome: string): void {
    for (;;) {
        const atual = focadoNoCabecalho();
        if (atual?.textContent?.includes(nome)) return;
        tecla(DIREITA);
        if (focadoNoCabecalho() === atual) throw new Error(`não existe aba "${nome}"`);
    }
}

let classicosId = '';

/** O que importa depois de cada ativação: as duas listas e o botão. */
function estadoDaLista() {
    return {
        padrao: storage.getWatchLater().map(item => item.title),
        classicos: listsService.get(classicosId)?.itens.map(item => item.title) ?? null,
        botao: botaoLimpar()?.textContent?.trim() ?? null,
    };
}

/** Parte sempre do MESMO estado: é o que torna os dois caminhos comparáveis. */
function semear(): void {
    installFakeStorage();
    storage.addWatchLater({ id: '1', type: 'movie', title: 'Padrão Um' });
    storage.addWatchLater({ id: '2', type: 'series', title: 'Padrão Dois' });
    const classicos = listsService.create('Clássicos');
    if (!classicos) throw new Error('não criou a lista');
    classicosId = classicos.id;
    // O mesmo título nas duas listas: é o que mostra de qual delas o 🗑️ tira
    listsService.toggleItem(classicosId, { id: '1', type: 'movie', title: 'Padrão Um' });
    listsService.toggleItem(classicosId, { id: '9', type: 'movie', title: 'Casablanca' });
}

/** Monta a Minha Lista, sobe pras abas e abre "Clássicos". */
function abrirClassicos(): void {
    render(<MyList onNavigate={() => {}} />);
    tecla(CIMA);
    focarAba('Clássicos');
    tecla(OK);
    expect(document.querySelector('.mylist-header .subtitle')?.textContent).toContain('Clássicos');
}

describe('Minha Lista — clicar faz o mesmo que a tecla', () => {
    it('"Limpar Tudo": o 1º clique só arma, como o 1º OK; o 2º apaga, como o 2º OK', () => {
        // Pela tecla
        semear();
        render(<MyList onNavigate={() => {}} />);
        tecla(CIMA);
        irAoUltimoSlot();
        expect(focadoNoCabecalho()).toBe(botaoLimpar());
        tecla(OK);
        const primeiroOk = estadoDaLista();
        tecla(OK);
        const segundoOk = estadoDaLista();
        cleanup();

        // Pelo clique, do mesmo estado
        semear();
        render(<MyList onNavigate={() => {}} />);
        // O 1º OK não apaga nada e o 2º apaga a lista padrão, deixando a
        // nomeada (senão a paridade valeria com os dois errados)
        expect(primeiroOk.padrao).toEqual(['Padrão Um', 'Padrão Dois']);
        expect(segundoOk.padrao).toEqual([]);
        expect(segundoOk.classicos).toEqual(['Padrão Um', 'Casablanca']);
        clicar(botaoLimpar()!);
        expect(estadoDaLista()).toEqual(primeiroOk);
        clicar(botaoLimpar()!);
        expect(estadoDaLista()).toEqual(segundoOk);
    });

    it('🗑️ num card de lista nomeada tira DELA, como o 🔴 — não da lista padrão', () => {
        // Relógio falso: tirar da lista PADRÃO acontece num setTimeout (a
        // animação do card). Drenar todos os timers antes de ler o estado é o
        // que prova que nenhum dos dois caminhos deixou remoção agendada
        vi.useFakeTimers();
        const drenarTimers = () => act(() => { vi.runAllTimers(); });

        // Pelo 🔴
        semear();
        abrirClassicos();
        tecla(BAIXO); // das abas pros cards
        expect(document.querySelector('.cards-grid .card.tv-focused .card-title')?.textContent).toBe('Padrão Um');
        tecla(VERMELHO);
        drenarTimers();
        const pelaTecla = estadoDaLista();
        cleanup();

        // Pelo 🗑️ do mesmo card, do mesmo estado
        semear();
        abrirClassicos();
        const card = Array.from(document.querySelectorAll('.cards-grid .card'))
            .find(c => c.querySelector('.card-title')?.textContent === 'Padrão Um');
        if (!card) throw new Error('o card "Padrão Um" não está na lista aberta');
        clicar(card.querySelector('.remove-btn')!);
        drenarTimers();

        // O 🔴 tirou de "Clássicos" e deixou a padrão inteira
        expect(pelaTecla.classicos).toEqual(['Casablanca']);
        expect(pelaTecla.padrao).toEqual(['Padrão Um', 'Padrão Dois']);
        expect(estadoDaLista()).toEqual(pelaTecla);
    });
});
