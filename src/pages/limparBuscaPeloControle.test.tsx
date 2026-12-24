// @vitest-environment jsdom
//
// T043 — O ✕ de limpar a busca das grades só existia para o mouse.
//
// Com texto na busca, o botão da lupa vira um ✕. Quem apaga o texto é o
// clique (handleToggle); o OK do controle naquele botão chama `open()` e
// REABRE o teclado com o texto (é o jeito de corrigir a busca). Não havia
// tecla que só limpasse:
//   - Filmes e Séries: VOLTAR na grade limpa a busca junto com TODOS os
//     filtros do momento (letra, gênero, tags, categoria) — não dá pra
//     desfazer só a busca;
//   - TV ao Vivo: VOLTAR ia direto pra barra lateral com a busca ainda
//     filtrando a grade; o único jeito era apagar letra por letra no
//     teclado da TV.
//
// Agora: 🔵 limpa a busca em Filmes e Séries (a 🔵 está livre lá — só a 🟡
// é usada), com a dica no rodapé e a linha no guia do controle. Na TV ao
// Vivo a 🔵 já oculta o canal, então quem limpa é o VOLTAR da grade, um
// degrau antes da barra lateral (o mesmo degrau de Filmes e Séries). O VOLTAR
// que FECHA O TECLADO não limpa, venha o campo do D-pad ou do ponteiro/mouse
// (o campo aberto pelo clique avisa a página, que põe o foco na lupa).
//
// Os testes montam as PÁGINAS DE VERDADE e dirigem tudo pelo controle (e um,
// pelo clique do ponteiro); só a rede (API/EPG) e o player são dublês.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, fireEvent, waitFor } from '@testing-library/react';
import { installFakeStorage } from '../testing/fakeStorage';
import { api } from '../services/api';
import { epgService } from '../services/epgService';
import { FocusContext, type FocusZone } from '../contexts/FocusContext';
import { RemoteGuide } from '../components/RemoteGuide';
import type { VODStream, Series as SeriesType, LiveStream, Category } from '../types';

vi.mock('../components/VideoPlayer', () => ({
    VideoPlayer: (props: { title: string }) => <div data-testid="player">{props.title}</div>,
}));

import { Movies } from './Movies';
import { Series } from './Series';
import { LiveTV } from './LiveTV';

const NOMES = ['Alfa', 'Bravo', 'Charlie', 'Delta', 'Eco'];

function filme(id: number, nome: string): VODStream {
    return {
        num: id,
        name: nome,
        stream_type: 'movie',
        stream_id: id,
        stream_icon: 'capa.jpg', // src vazio faz o React reclamar no console
        container_extension: 'mp4',
        custom_sid: '',
        direct_source: '',
        added: '0',
        category_id: '1',
        rating: '',
        rating_5based: 0,
        backdrop_path: [],
        youtube_trailer: '',
        episode_run_time: '',
        cover: '',
        plot: '',
        cast: '',
    } as unknown as VODStream;
}

function serie(id: number, nome: string): SeriesType {
    return {
        num: id,
        name: nome,
        series_id: id,
        cover: 'capa.jpg',
        plot: '',
        cast: '',
        director: '',
        genre: '',
        release_date: '',
        last_modified: '0',
        rating: '',
        rating_5based: 0,
        backdrop_path: [],
        youtube_trailer: '',
        episode_run_time: '',
        category_id: '1',
        tmdb_id: '',
    } as unknown as SeriesType;
}

function canal(stream_id: number, name: string): LiveStream {
    return {
        num: stream_id,
        name,
        stream_type: 'live',
        stream_id,
        stream_icon: '',
        epg_channel_id: `epg.${stream_id}`,
        added: '',
        category_id: '1',
        custom_sid: '',
        tv_archive: 0,
        direct_source: '',
        tv_archive_duration: 0,
    };
}

const CATEGORIAS: Category[] = [{ category_id: '1', category_name: 'Tudo', parent_id: 0 } as Category];

// Cada tecla num act ASSÍNCRONO: o useTVNavigation troca o ouvinte num effect,
// e a tecla seguinte tem de chegar ao ouvinte do estado NOVO.
async function tecla(key: string) {
    await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        await Promise.resolve();
    });
}

function campo(): HTMLInputElement {
    return document.querySelector('.search-input') as HTMLInputElement;
}

/**
 * O caminho do controle até o teclado: ▲ da 1ª linha da grade sobe pro botão
 * da lupa e o OK nele abre o campo (open() foca o input = IME do Tizen).
 */
async function abrirTeclado(): Promise<HTMLInputElement> {
    await tecla('ArrowUp');
    await waitFor(() => expect(document.querySelector('.search-btn.tv-focused')).not.toBeNull());
    await tecla('Enter');
    const input = campo();
    await waitFor(() => expect(document.activeElement).toBe(input));
    return input;
}

/** Digita no campo como o teclado da TV e fecha com o OK de dentro do campo. */
async function buscar(texto: string) {
    const input = await abrirTeclado();
    act(() => { fireEvent.change(input, { target: { value: texto } }); });
    // OK dentro do campo: o useTVNavigation fecha o teclado (blur) e devolve
    // o controle à página, com o texto ainda filtrando a grade
    await act(async () => {
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        await Promise.resolve();
    });
    expect(document.activeElement).not.toBe(input);
}

function textos(seletor: string): string[] {
    return Array.from(document.querySelectorAll(seletor)).map(el => (el.textContent ?? '').trim());
}

function rodape(seletor: string): string {
    return document.querySelector(seletor)?.textContent ?? '';
}

let setFocusZone: ReturnType<typeof vi.fn<(zone: FocusZone) => void>>;

function montar(pagina: React.ReactNode) {
    render(
        <FocusContext.Provider value={{ focusZone: 'content', setFocusZone }}>
            {pagina}
        </FocusContext.Provider>
    );
}

beforeEach(() => {
    if (!Element.prototype.scrollIntoView) {
        Element.prototype.scrollIntoView = function () { /* jsdom */ };
    }
    installFakeStorage();
    sessionStorage.clear();
    setFocusZone = vi.fn<(zone: FocusZone) => void>();
    vi.spyOn(api, 'getVODStreams').mockResolvedValue(NOMES.map((n, i) => filme(i + 1, n)));
    vi.spyOn(api, 'getVodCategories').mockResolvedValue(CATEGORIAS);
    vi.spyOn(api, 'getSeries').mockResolvedValue(NOMES.map((n, i) => serie(i + 1, n)));
    vi.spyOn(api, 'getSeriesCategories').mockResolvedValue(CATEGORIAS);
    vi.spyOn(api, 'getLiveStreams').mockResolvedValue(NOMES.map((n, i) => canal(i + 1, n)));
    vi.spyOn(api, 'getLiveCategories').mockResolvedValue(CATEGORIAS);
    vi.spyOn(api, 'getLiveStreamUrl').mockImplementation(id => `http://provedor.invalid/live/${id}.ts`);
    vi.spyOn(epgService, 'getChannelEpg').mockResolvedValue({ now: null, next: null, programs: [] });
});

afterEach(async () => {
    cleanup();
    // A carga da página desmontada ainda termina depois do cleanup e grava o
    // cache de boot; sem esperar aqui ela vazava pro teste seguinte (PR #92).
    await new Promise(resolve => setTimeout(resolve, 0));
    vi.restoreAllMocks();
});

describe('Filmes e Séries — 🔵 limpa a busca', () => {
    const casos = [
        { tela: 'Filmes', pagina: () => <Movies />, titulo: '.movie-title', card: '.movie-card', dicas: '.movies-hints' },
        { tela: 'Séries', pagina: () => <Series />, titulo: '.series-title', card: '.series-card', dicas: '.series-hints' },
    ];

    for (const { tela, pagina, titulo, card, dicas } of casos) {
        const focado = () => document.querySelector(`${card}.tv-focused ${titulo}`)?.textContent?.trim();

        it(`${tela}: 🔵 apaga o texto, recolhe a barra e a grade volta inteira`, async () => {
            montar(pagina());
            // Espera a CONDIÇÃO: a lista DESTE teste na grade
            await waitFor(() => expect(textos(titulo)).toEqual(NOMES));
            // Sem busca, o rodapé não oferece limpar nada
            expect(rodape(dicas)).not.toContain('🔵');

            await buscar('e');
            await waitFor(() => expect(textos(titulo)).toEqual(['Charlie', 'Delta', 'Eco']));
            // O botão mostra o ✕ ("limpar") e o rodapé ensina a tecla
            expect(document.querySelector('.search-btn .clear-icon')).not.toBeNull();
            expect(rodape(dicas)).toMatch(/🔵\s*Limpar busca/);

            // De volta à grade (o OK do campo deixou o foco no botão da lupa),
            // no 3º card do resultado
            await tecla('ArrowDown');
            await tecla('ArrowRight');
            await tecla('ArrowRight');
            await waitFor(() => expect(focado()).toBe('Eco'));
            await tecla('ColorF3Blue');

            expect(campo().value).toBe('');
            await waitFor(() => expect(textos(titulo)).toEqual(NOMES));
            // A grade voltou inteira: o foco recomeça do 1º card (como no
            // VOLTAR), e não num 3º card qualquer da lista nova
            expect(focado()).toBe('Alfa');
            expect(document.querySelector('.search-btn .clear-icon')).toBeNull();
            expect(document.querySelector('.search-input-wrapper.expanded')).toBeNull();
            expect(rodape(dicas)).not.toContain('🔵');
            // Limpar a busca não é sair da página
            expect(setFocusZone).not.toHaveBeenCalled();
        });

        it(`${tela}: 🔵 limpa SÓ a busca — a categoria escolhida continua`, async () => {
            // Duas categorias: Ação = Alfa, Bravo, Delta · Drama = Charlie, Eco
            const acao = ['Alfa', 'Bravo', 'Delta'];
            const cats: Category[] = [
                { category_id: '1', category_name: 'Ação', parent_id: 0 } as Category,
                { category_id: '2', category_name: 'Drama', parent_id: 0 } as Category,
            ];
            const daCategoria = <T extends { name: string; category_id: string }>(item: T): T =>
                ({ ...item, category_id: acao.includes(item.name) ? '1' : '2' });
            vi.spyOn(api, 'getVodCategories').mockResolvedValue(cats);
            vi.spyOn(api, 'getSeriesCategories').mockResolvedValue(cats);
            vi.spyOn(api, 'getVODStreams').mockResolvedValue(NOMES.map((n, i) => daCategoria(filme(i + 1, n))));
            vi.spyOn(api, 'getSeries').mockResolvedValue(NOMES.map((n, i) => daCategoria(serie(i + 1, n))));
            montar(pagina());
            await waitFor(() => expect(textos(titulo)).toEqual(NOMES));

            // Categoria pelo controle: ▲ barra do topo, ▶ menu, OK abre o painel
            await tecla('ArrowUp');
            await tecla('ArrowRight');
            await tecla('Enter');
            await waitFor(() => expect(document.querySelectorAll('.category-item').length).toBeGreaterThan(0));
            const itemAcao = Array.from(document.querySelectorAll('.category-item'))
                .find(el => el.textContent?.includes('Ação')) as HTMLElement;
            act(() => { fireEvent.click(itemAcao); });
            // O painel fecha com animação; a página só volta a ouvir depois
            await waitFor(() => expect(document.querySelectorAll('.category-item').length).toBe(0));
            await waitFor(() => expect(textos(titulo)).toEqual(acao));

            // Escolher a categoria leva o foco ao primeiro card (item 39): ▲ volta ao topo
            await tecla('ArrowUp');
            // Busca pela lupa (◀ volta do menu pra lupa, OK abre o campo)
            await tecla('ArrowLeft');
            await waitFor(() => expect(document.querySelector('.search-btn.tv-focused')).not.toBeNull());
            await tecla('Enter');
            const input = campo();
            await waitFor(() => expect(document.activeElement).toBe(input));
            act(() => { fireEvent.change(input, { target: { value: 'bravo' } }); });
            await act(async () => {
                input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
                await Promise.resolve();
            });
            await waitFor(() => expect(textos(titulo)).toEqual(['Bravo']));

            await tecla('ColorF3Blue');
            expect(campo().value).toBe('');
            // Volta a categoria inteira — não o catálogo inteiro (isso é o VOLTAR)
            await waitFor(() => expect(textos(titulo)).toEqual(acao));
        });

        it(`${tela}: sem busca, 🔵 não faz nada`, async () => {
            montar(pagina());
            await waitFor(() => expect(textos(titulo)).toEqual(NOMES));
            // A grade pintou FORA do act (a API resolveu sozinha): o ouvinte de
            // tecla ainda pode ser o da tela vazia, e um → dele iria pro card -1.
            // ▲/▼ não dependem da lista e renderizam DENTRO do act, que troca o
            // ouvinte; só depois os → que andam pela grade.
            await tecla('ArrowUp');
            await waitFor(() => expect(document.querySelector('.search-btn.tv-focused')).not.toBeNull());
            await tecla('ArrowDown');
            await tecla('ArrowRight');
            await tecla('ArrowRight');
            await waitFor(() => expect(focado()).toBe('Charlie'));
            await tecla('ColorF3Blue');
            expect(textos(titulo)).toEqual(NOMES);
            // Nem o foco se mexe
            expect(focado()).toBe('Charlie');
            expect(document.querySelector('.search-input-wrapper.expanded')).toBeNull();
            expect(setFocusZone).not.toHaveBeenCalled();
        });
    }

    it('o guia do controle ensina a tecla de limpar: 🔵 em Filmes e Séries, VOLTAR na TV ao Vivo', () => {
        const { container } = render(<RemoteGuide onClose={() => { /* não interessa */ }} />);
        const linhasDa = (titulo: string) => {
            const secao = Array.from(container.querySelectorAll('.guide-section'))
                .find(s => s.querySelector('.guide-section-title')?.textContent === titulo);
            return Array.from(secao?.querySelectorAll('.guide-row') ?? []).map(l => l.textContent ?? '');
        };
        expect(linhasDa('Filmes e Séries').some(l => /🔵.*[Ll]impar a busca/.test(l))).toBe(true);
        expect(linhasDa('TV ao Vivo').some(l => /VOLTAR.*[Ll]impar a busca/.test(l))).toBe(true);
    });
});

describe('TV ao Vivo — VOLTAR na grade limpa a busca antes de sair', () => {
    function nomesNaGrade(): string[] {
        return Array.from(document.querySelectorAll('.channel-card .channel-name')).map(card =>
            Array.from(card.childNodes)
                .filter(node => node.nodeType === Node.TEXT_NODE)
                .map(node => node.textContent ?? '')
                .join('')
                .trim());
    }

    async function montarTV() {
        montar(<LiveTV />);
        // A TV ao vivo pinta primeiro o cache de boot e só depois a API:
        // espera a lista DESTE teste na grade
        await waitFor(() => expect(api.getLiveStreams).toHaveBeenCalled());
        await waitFor(() => expect(nomesNaGrade()).toEqual(NOMES));
    }

    it('1º VOLTAR limpa a busca e fica na grade; 2º vai pra barra lateral', async () => {
        await montarTV();
        await buscar('bravo');
        await waitFor(() => expect(nomesNaGrade()).toEqual(['Bravo']));
        // Na barra do topo o VOLTAR não limpa (é o que fecha o teclado)
        expect(rodape('.livetv-hints')).not.toMatch(/Limpar busca/);

        // O OK de dentro do campo deixou o foco na barra do topo; ↓ volta pra grade
        await tecla('ArrowDown');
        await waitFor(() => expect(document.querySelector('.channel-card.tv-focused')).not.toBeNull());
        expect(rodape('.livetv-hints')).toMatch(/← Limpar busca/);

        await tecla('XF86Back');
        expect(campo().value).toBe('');
        await waitFor(() => expect(nomesNaGrade()).toEqual(NOMES));
        expect(document.querySelector('.search-input-wrapper.expanded')).toBeNull();
        expect(setFocusZone).not.toHaveBeenCalled();
        expect(rodape('.livetv-hints')).not.toMatch(/Limpar busca/);

        await tecla('XF86Back');
        expect(setFocusZone).toHaveBeenCalledWith('sidebar');
    });

    it('VOLTAR que fecha o teclado NÃO apaga o texto recém-digitado', async () => {
        await montarTV();
        const input = await abrirTeclado();
        act(() => { fireEvent.change(input, { target: { value: 'bravo' } }); });
        // VOLTAR dentro do campo: fecha o teclado (blur) e chega ao onBack da página
        await act(async () => {
            input.dispatchEvent(new KeyboardEvent('keydown', { key: 'XF86Back', bubbles: true, cancelable: true }));
            await Promise.resolve();
        });
        expect(campo().value).toBe('bravo');
        await waitFor(() => expect(nomesNaGrade()).toEqual(['Bravo']));
    });

    it('campo aberto pelo ponteiro/mouse: VOLTAR que fecha o teclado NÃO apaga o texto', async () => {
        await montarTV();
        // O D-pad passeia pela barra do topo (3º botão) e volta pra GRADE;
        // quem abre o campo é o clique do ponteiro (Smart Remote / mouse da Web)
        await tecla('ArrowUp');
        await tecla('ArrowRight');
        await tecla('ArrowRight');
        await tecla('ArrowDown');
        await waitFor(() => expect(document.querySelector('.channel-card.tv-focused')).not.toBeNull());
        const botao = document.querySelector('.search-btn') as HTMLButtonElement;
        act(() => { fireEvent.click(botao); });
        const input = campo();
        await waitFor(() => expect(document.activeElement).toBe(input));
        // O campo mora na barra do topo: o anel do D-pad vai pra lupa
        expect(document.querySelector('.search-btn.tv-focused')).not.toBeNull();
        expect(document.querySelector('.channel-card.tv-focused')).toBeNull();
        act(() => { fireEvent.change(input, { target: { value: 'bravo' } }); });
        await act(async () => {
            input.dispatchEvent(new KeyboardEvent('keydown', { key: 'XF86Back', bubbles: true, cancelable: true }));
            await Promise.resolve();
        });
        expect(document.activeElement).not.toBe(input);
        expect(campo().value).toBe('bravo');
        await waitFor(() => expect(nomesNaGrade()).toEqual(['Bravo']));
    });

    it('com a ficha aberta, VOLTAR fecha a ficha (e o rodapé não promete limpar)', async () => {
        await montarTV();
        await buscar('bravo');
        await waitFor(() => expect(nomesNaGrade()).toEqual(['Bravo']));
        await tecla('ArrowDown');
        await waitFor(() => expect(document.querySelector('.channel-card.tv-focused')).not.toBeNull());
        // OK abre a ficha; ↓ devolve o anel à grade com a ficha ainda aberta
        await tecla('Enter');
        await waitFor(() => expect(document.querySelector('.channel-preview')).not.toBeNull());
        await tecla('ArrowDown');
        await waitFor(() => expect(document.querySelector('.channel-card.tv-focused')).not.toBeNull());
        expect(rodape('.livetv-hints')).not.toMatch(/Limpar busca/);

        await tecla('XF86Back');
        expect(document.querySelector('.channel-preview')).toBeNull();
        expect(campo().value).toBe('bravo');
        // Ficha fechada: agora sim o próximo VOLTAR é o que limpa
        expect(rodape('.livetv-hints')).toMatch(/← Limpar busca/);
    });

    it('busca sem resultado: ↓ leva ao menu e o VOLTAR ainda limpa a busca, sem sair da página', async () => {
        await montarTV();
        await buscar('zzz');
        await waitFor(() => expect(nomesNaGrade()).toEqual([]));
        await tecla('ArrowDown');
        await waitFor(() => expect(document.querySelector('.category-toggle-btn.tv-focused')).not.toBeNull());
        expect(rodape('.livetv-hints')).toMatch(/← Limpar busca/);

        await tecla('XF86Back');
        expect(campo().value).toBe('');
        await waitFor(() => expect(nomesNaGrade()).toEqual(NOMES));
        expect(setFocusZone).not.toHaveBeenCalled();
    });

    it('🔴 que esvazia a grade e 🔴 de novo: o anel volta ao card, não fica no menu', async () => {
        // Sem EPG nenhum, o 🔴 (só com guia) esvazia a grade
        vi.spyOn(api, 'getLiveStreams').mockResolvedValue(NOMES.map((n, i) => ({ ...canal(i + 1, n), epg_channel_id: '' })));
        montar(<LiveTV />);
        await waitFor(() => expect(nomesNaGrade()).toEqual(NOMES));
        await tecla('ColorF0Red');
        await waitFor(() => expect(nomesNaGrade()).toEqual([]));
        await waitFor(() => expect(document.querySelector('.category-toggle-btn.tv-focused')).not.toBeNull());
        await tecla('ColorF0Red');
        await waitFor(() => expect(nomesNaGrade()).toEqual(NOMES));
        await waitFor(() => expect(document.querySelector('.channel-card.tv-focused')).not.toBeNull());
        expect(document.querySelector('.category-toggle-btn.tv-focused')).toBeNull();
    });

    it('🔵 continua ocultando o canal (não virou "limpar busca" aqui)', async () => {
        await montarTV();
        await buscar('bravo');
        await waitFor(() => expect(nomesNaGrade()).toEqual(['Bravo']));
        await tecla('ArrowDown');
        await waitFor(() => expect(document.querySelector('.channel-card.tv-focused')).not.toBeNull());
        await tecla('ColorF3Blue');
        expect(campo().value).toBe('bravo');
        // ...e o canal em foco saiu da lista
        await waitFor(() => expect(nomesNaGrade()).toEqual([]));
    });
});

// Execução: npx vitest run src/pages/limparBuscaPeloControle.test.tsx
