// @vitest-environment jsdom
//
// O cabeçalho da TV ao vivo: barra de botões, categoria aberta e CH±.
//
//  - T017: o foco da barra era um número sobre uma lista que muda de tamanho
//    (🙈, ⭐ Agora e ⚽ Jogos entram e saem). 🔵 inseria o 🙈 e o anel passava
//    sozinho para ele; 🟡 tirando o último favorito deixava o índice além do
//    fim e nenhum botão acendia.
//  - 38: quatro botões eram só desenho (🧬 📅 📊 🎲).
//  - 39: depois de escolher uma categoria nada na tela dizia qual era, e o foco
//    ficava no botão do menu.
//  - 37: CH+/CH− não faziam nada na grade.
//  - 90: a lista de hoje chega por baixo da guardada e o anel pulava de canal.
//
// A página roda DE VERDADE e tudo sai pelo controle; só a rede e o player são
// dublês.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, screen, waitFor } from '@testing-library/react';
import { installFakeStorage } from '../testing/fakeStorage';
import { api } from '../services/api';
import { epgService } from '../services/epgService';
import { storage } from '../services/storage';
import { FocusContext, type FocusZone } from '../contexts/FocusContext';
import type { LiveStream, Category } from '../types';

const listasDoPlayer: unknown[] = [];
vi.mock('../components/VideoPlayer', () => ({
    VideoPlayer: (props: { title: string; channelList?: unknown }) => {
        listasDoPlayer.push(props.channelList);
        return <div data-testid="player">{props.title}</div>;
    },
}));

import { LiveTV } from './LiveTV';
import { COLUNAS_DA_GRADE } from './liveTvGrade';

function canal(id: number, categoria = '1'): LiveStream {
    return {
        num: id,
        name: `Canal n${id}`, // sem sufixo de qualidade: o 🧬 não junta dois
        stream_type: 'live',
        stream_id: id,
        stream_icon: '',
        epg_channel_id: `epg.${id}`,
        added: '',
        category_id: categoria,
        custom_sid: '',
        tv_archive: 0,
        direct_source: '',
        tv_archive_duration: 0,
    };
}

const CATEGORIAS: Category[] = [
    { category_id: '1', category_name: 'Variedades', parent_id: 0 },
    { category_id: '2', category_name: 'Esportes', parent_id: 0 },
    { category_id: '3', category_name: 'Vazia', parent_id: 0 },
];

async function tecla(key: string) {
    await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        await Promise.resolve();
    });
}

function anel(): string | null {
    const card = document.querySelector('.channel-card.tv-focused .channel-name');
    if (!card) return null;
    return Array.from(card.childNodes)
        .filter(node => node.nodeType === Node.TEXT_NODE)
        .map(node => node.textContent ?? '')
        .join('')
        .trim();
}

/** Texto do botão da barra com o anel (null se nenhum acende). */
function botaoFocado(): string | null {
    const botoes = document.querySelectorAll('.livetv-toolbar .toolbar-btn.tv-focused');
    expect(botoes.length, 'no máximo um botão da barra com anel').toBeLessThanOrEqual(1);
    return botoes[0]?.textContent?.trim() ?? null;
}

let setFocusZone: ReturnType<typeof vi.fn<(zone: FocusZone) => void>>;

async function montar(canais: LiveStream[]) {
    vi.spyOn(api, 'getLiveStreams').mockResolvedValue(canais);
    const pagina = render(
        <FocusContext.Provider value={{ focusZone: 'content', setFocusZone }}>
            <LiveTV />
        </FocusContext.Provider>,
    );
    await waitFor(() => expect(anel()).toBe(canais[0].name));
    await waitFor(() => expect(document.querySelectorAll('.channel-card').length).toBeGreaterThan(0));
    return pagina;
}

beforeEach(() => {
    if (!Element.prototype.scrollIntoView) {
        Element.prototype.scrollIntoView = function () { /* jsdom */ };
    }
    installFakeStorage();
    sessionStorage.clear();
    setFocusZone = vi.fn<(zone: FocusZone) => void>();
    vi.spyOn(api, 'getLiveCategories').mockResolvedValue(CATEGORIAS);
    vi.spyOn(api, 'getLiveStreamUrl').mockImplementation(id => `http://provedor.invalid/live/${id}.ts`);
    vi.spyOn(epgService, 'getChannelEpg').mockResolvedValue({ now: null, next: null, programs: [] });
});

afterEach(async () => {
    cleanup();
    await new Promise(resolve => setTimeout(resolve, 0));
    vi.restoreAllMocks();
});

const TRES_CANAIS = [canal(1), canal(2), canal(3)];

describe('T017 — o foco da barra segue o botão, não a posição', () => {
    it('🔵 oculta um canal, o 🙈 entra na barra e o anel continua em ⭐ Agora', async () => {
        storage.toggleFavorite({ id: '1', type: 'channel', title: 'Canal n1' });
        await montar(TRES_CANAIS);

        // ↑ barra (busca), → menu, → 🧬, → 📅, → 📊, → 🎲, → ⭐ Agora
        await tecla('ArrowUp');
        for (let i = 0; i < 6; i++) await tecla('ArrowRight');
        expect(botaoFocado()).toContain('Agora');

        // Desce para o Canal n1 e oculta: o 🙈 passa a existir ANTES do ⭐ Agora
        await tecla('ArrowDown');
        expect(anel()).toBe('Canal n1');
        await tecla('ColorF3Blue');
        expect(document.body.textContent).toContain('🙈 1');

        await tecla('ArrowUp');
        expect(botaoFocado()).toContain('Agora');
    });

    it('🟡 tira o último favorito: o anel não fica sem botão e o OK abre o botão do foco', async () => {
        storage.toggleFavorite({ id: '1', type: 'channel', title: 'Canal n1' });
        await montar(TRES_CANAIS);

        // Foco em ⏰ Lembretes (último botão)
        await tecla('ArrowUp');
        for (let i = 0; i < 20; i++) await tecla('ArrowRight');
        expect(botaoFocado()).toContain('Lembretes');

        // O ⭐ Agora some quando o último favorito sai
        await tecla('ArrowDown');
        await tecla('ColorF2Yellow');
        expect(document.body.textContent).not.toContain('Agora');

        await tecla('ArrowUp');
        expect(botaoFocado(), 'algum botão tem de acender').toContain('Lembretes');
        await tecla('Enter');
        expect(document.querySelector('.live-panel-title')?.textContent).toContain('Meus lembretes');
    });

    it('o botão focado some e o foco cai no vizinho que ocupa o lugar dele', async () => {
        storage.toggleFavorite({ id: '1', type: 'channel', title: 'Canal n1' });
        await montar(TRES_CANAIS);

        await tecla('ArrowUp');
        for (let i = 0; i < 6; i++) await tecla('ArrowRight');
        expect(botaoFocado()).toContain('Agora');

        // Desfavorita pelo mouse-equivalente: desce e 🟡, o ⭐ Agora desaparece
        await tecla('ArrowDown');
        await tecla('ColorF2Yellow');
        await tecla('ArrowUp');
        expect(botaoFocado()).toContain('Lembretes');
    });
});

describe('item 38 — o botão focado da barra diz o que faz', () => {
    it('o botão do guia tem texto e a etiqueta mostra o nome e o estado do botão focado', async () => {
        await montar(TRES_CANAIS);
        expect(Array.from(document.querySelectorAll('.livetv-toolbar .toolbar-btn')).some(b => b.textContent?.includes('Guia'))).toBe(true);

        await tecla('ArrowUp');
        expect(document.querySelector('.livetv-toolbar-etiqueta'), 'na busca não há etiqueta de botão').toBeNull();

        await tecla('ArrowRight');
        await tecla('ArrowRight'); // 🧬
        const etiqueta = () => document.querySelector('.livetv-toolbar-etiqueta')?.textContent;
        expect(etiqueta()).toBe('Agrupar qualidades: ligado');
        await tecla('Enter');
        expect(etiqueta()).toBe('Agrupar qualidades: desligado');

        await tecla('ArrowRight'); // 📅
        expect(etiqueta()).toBe('Só canais com guia: desligado');
        await tecla('ArrowRight'); // 📊
        expect(etiqueta()).toBe('Guia de programação');
        await tecla('ArrowRight'); // 🎲
        expect(etiqueta()).toBe('Canal aleatório');

        await tecla('ArrowDown');
        expect(document.querySelector('.livetv-toolbar-etiqueta')).toBeNull();
    });
});

/** Escolhe a categoria pelo menu: ↑ barra, → menu, OK, ↓×n, OK. */
async function escolherCategoria(descidas: number) {
    await tecla('ArrowUp');
    await tecla('ArrowRight');
    await tecla('Enter');
    await waitFor(() => expect(document.querySelector('.category-panel.open')).not.toBeNull());
    for (let i = 0; i < descidas; i++) await tecla('ArrowDown');
    await tecla('Enter');
    await waitFor(() => expect(document.querySelector('.category-panel')).toBeNull(), { timeout: 3000 });
}

describe('item 39 — qual categoria está aberta', () => {
    it('a categoria aberta some da lista de hoje: volta para Todos, sem título "Favoritos" e com foco', async () => {
        const antigos = [canal(1), canal(2), canal(3), canal(4, '2'), canal(5, '2')];
        const entregar = await segundaVisita(antigos, [
            CATEGORIAS[0],
            { category_id: '20', category_name: 'Esportes', parent_id: 0 },
            CATEGORIAS[2],
        ]);
        await escolherCategoria(3); // Esportes
        expect(document.querySelector('.livetv-categoria-titulo')?.textContent).toBe('Esportes · 2 canais');

        // Hoje Esportes tem outro id e a lista guardada não casa mais
        const hoje = antigos.map(c => c.category_id === '2' ? { ...c, category_id: '20' } : c);
        await entregar(hoje);
        await waitFor(() => expect(document.querySelector('.livetv-categoria-titulo')).toBeNull());
        expect(document.querySelectorAll('.channel-card').length).toBe(5);
        expect(anel(), 'primeiro canal, não o antigo').toBe('Canal n1');
    });

    const CANAIS = [canal(1), canal(2), canal(3), canal(4, '2'), canal(5, '2')];

    it('o título diz a categoria e quantos canais ela tem, e o foco vai para o primeiro canal', async () => {
        await montar(CANAIS);
        expect(document.querySelector('.livetv-categoria-titulo'), 'em Todos não há título').toBeNull();

        // all, ⭐ Favoritos, Variedades, Esportes
        await escolherCategoria(3);
        expect(document.querySelector('.livetv-categoria-titulo')?.textContent).toBe('Esportes · 2 canais');
        expect(anel()).toBe('Canal n4');
        expect(botaoFocado()).toBeNull();
    });

    it('categoria sem canal: o título aparece e o foco fica no botão do menu, não some', async () => {
        await montar(CANAIS);
        await escolherCategoria(4); // Vazia
        expect(document.querySelector('.livetv-categoria-titulo')?.textContent).toBe('Vazia · 0 canais');
        expect(anel()).toBeNull();
        expect(document.querySelector('.category-toggle-btn.tv-focused')).not.toBeNull();
    });

    it('o menu não escreve palavra no quadradinho nem repete o macaquinho: Animação não vira Ação', async () => {
        const categorias: Category[] = [
            { category_id: '1', category_name: 'FILMES | ANIMAÇÃO', parent_id: 0 },
        ];
        vi.spyOn(api, 'getLiveCategories').mockResolvedValue(categorias);
        await montar([canal(1)]);
        await tecla('ArrowUp');
        await tecla('ArrowRight');
        await tecla('Enter');
        await waitFor(() => expect(document.querySelector('.category-panel.open')).not.toBeNull());
        const painel = document.querySelector('.category-panel') as HTMLElement;
        expect(painel.querySelector('.category-icon')).toBeNull();
        expect(painel.textContent).toContain('FILMES | ANIMAÇÃO');
        expect(painel.textContent).not.toMatch(/\bAção\b/);
        expect(screen.getAllByText('⭐ Favoritos')).toHaveLength(1);
    });
});

describe('item 37 — CH+/CH− pulam uma página na grade', () => {
    it('CH− desce 3 fileiras de canais, CH+ sobe, e nos extremos para', async () => {
        const pagina = COLUNAS_DA_GRADE * 3;
        const muitos = Array.from({ length: 40 }, (_, i) => canal(i + 1));
        await montar(muitos);

        await tecla('ChannelDown');
        expect(anel()).toBe(`Canal n${pagina + 1}`);
        await tecla('ChannelDown');
        expect(anel()).toBe(`Canal n${2 * pagina + 1}`);
        await tecla('ChannelDown');
        expect(anel()).toBe('Canal n40');
        await tecla('ChannelUp');
        expect(anel()).toBe(`Canal n${40 - pagina}`);
        for (let i = 0; i < 3; i++) await tecla('ChannelUp');
        expect(anel()).toBe('Canal n1');
    });

    it('as dicas do rodapé ensinam o CH±', async () => {
        await montar(TRES_CANAIS);
        expect(document.querySelector('.livetv-hints')?.textContent).toContain('CH± Página');
    });

    it('no menu de categorias CH± anda dez linhas', async () => {
        const muitas: Category[] = Array.from({ length: 30 }, (_, i) => ({
            category_id: String(100 + i), category_name: `Cat ${i + 1}`, parent_id: 0,
        }));
        vi.spyOn(api, 'getLiveCategories').mockResolvedValue(muitas);
        await montar(TRES_CANAIS);
        await tecla('ArrowUp');
        await tecla('ArrowRight');
        await tecla('Enter');
        await waitFor(() => expect(document.querySelector('.category-panel.open')).not.toBeNull());
        const focada = () => document.querySelector('.category-item.tv-focused .category-name')?.textContent;
        await tecla('ChannelDown');
        // all, ⭐ Favoritos, Cat 1...: a linha 10 é a "Cat 9"
        expect(focada()).toBe('Cat 9');
        await tecla('ChannelUp');
        expect(focada()).toBe('Todos os Canais');
    });
});

/**
 * 1ª visita grava o catálogo; na 2ª ele aparece na hora e o de hoje fica
 * pendente até `chegou(...)`.
 */
async function segundaVisita(antigos: LiveStream[], categoriasDeHoje: Category[] = CATEGORIAS) {
    const primeira = await montar(antigos);
    primeira.unmount();
    await new Promise(resolve => setTimeout(resolve, 0));
    vi.restoreAllMocks();

    let chegou!: (lista: LiveStream[]) => void;
    vi.spyOn(api, 'getLiveStreams').mockReturnValue(new Promise(resolve => { chegou = resolve; }));
    vi.spyOn(api, 'getLiveCategories').mockResolvedValue(categoriasDeHoje);
    vi.spyOn(api, 'getLiveStreamUrl').mockImplementation(id => `http://provedor.invalid/live/${id}.ts`);
    vi.spyOn(epgService, 'getChannelEpg').mockResolvedValue({ now: null, next: null, programs: [] });
    render(
        <FocusContext.Provider value={{ focusZone: 'content', setFocusZone }}>
            <LiveTV />
        </FocusContext.Provider>,
    );
    await waitFor(() => expect(anel()).toBe(antigos[0].name));
    return async (lista: LiveStream[]) => {
        await act(async () => {
            chegou(lista);
            await Promise.resolve();
        });
    };
}

function nomesDosCards(): string[] {
    return Array.from(document.querySelectorAll('.channel-card .channel-name')).map(n => n.textContent?.trim() ?? '');
}

describe('item 90 — a lista nova não troca o canal sob o anel', () => {
    it('lista guardada na tela, 3 setas, chegam 2 canais novos no topo: o anel segue no mesmo canal', async () => {
        const antigos = Array.from({ length: 30 }, (_, i) => canal(i + 1));
        const entregar = await segundaVisita(antigos);
        await tecla('ArrowRight');
        await tecla('ArrowRight');
        await tecla('ArrowRight');
        expect(anel()).toBe('Canal n4');

        await entregar([canal(101), canal(102), ...antigos]);
        await waitFor(() => expect(document.querySelectorAll('.channel-card').length).toBe(32));
        expect(anel()).toBe('Canal n4');
    });

    it('com o foco na barra, 400 canais novos no topo não deixam a grade em branco', async () => {
        const antigos = Array.from({ length: 30 }, (_, i) => canal(i + 1));
        const entregar = await segundaVisita(antigos);
        await tecla('ArrowUp'); // cabeçalho
        expect(document.querySelector('.channel-card.tv-focused')).toBeNull();

        const novos = Array.from({ length: 400 }, (_, i) => canal(1001 + i));
        await entregar([...novos, ...antigos]);
        // O ↓ da barra vai para o canal 0: a janela tem de começar nele
        await waitFor(() => expect(nomesDosCards()).toContain('Canal n1001'));
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); });
        expect(nomesDosCards()[0]).toBe('Canal n1001');
        await tecla('ArrowDown');
        expect(anel()).toBe('Canal n1001');
    });

    it('com a ficha aberta, 400 canais novos no topo: a grade rola até o canal da ficha', async () => {
        const antigos = Array.from({ length: 30 }, (_, i) => canal(i + 1));
        const entregar = await segundaVisita(antigos);
        await tecla('Enter'); // abre a ficha do canal 1
        await waitFor(() => expect(document.querySelector('.channel-preview')).not.toBeNull());

        // O jsdom não faz layout: o card sob o foco fica "abaixo" da área visível
        // e o scrollTop registra quem pediu para rolar
        const container = document.querySelector('.livetv-content') as HTMLElement;
        let rolou = 0;
        Object.defineProperty(container, 'scrollTop', {
            configurable: true,
            get: () => rolou,
            set: (valor: number) => { rolou = valor; },
        });
        const original = Element.prototype.getBoundingClientRect;
        vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
            if (this === container) return { top: 0, bottom: 1000, left: 0, right: 1000, width: 1000, height: 1000, x: 0, y: 0, toJSON: () => ({}) };
            if (this.classList.contains('channel-card')) return { top: 1500, bottom: 1600, left: 0, right: 100, width: 100, height: 100, x: 0, y: 1500, toJSON: () => ({}) };
            return original.call(this);
        });

        const novos = Array.from({ length: 400 }, (_, i) => canal(1001 + i));
        await entregar([...novos, ...antigos]);
        await waitFor(() => expect(nomesDosCards()).toContain('Canal n1'));
        expect(rolou, 'a rolagem acompanhou o canal da ficha').toBeGreaterThan(0);
    });
});

describe('lista de hoje que chega com a Agenda aberta ou durante a carga', () => {
    it('Agenda aberta numa categoria que some da lista de hoje: o controle continua respondendo', async () => {
        const antigos = [canal(1), canal(2), canal(3), canal(4, '2'), canal(5, '2')];
        const entregar = await segundaVisita(antigos, [
            CATEGORIAS[0],
            { category_id: '20', category_name: 'Esportes', parent_id: 0 },
            CATEGORIAS[2],
        ]);
        await escolherCategoria(3); // Esportes, pela lista guardada
        await tecla('Enter'); // ficha do canal 4
        await waitFor(() => expect(document.querySelector('.channel-preview')).not.toBeNull());
        await act(async () => {
            screen.getByText(/Agenda/, { selector: 'button' }).click();
            await Promise.resolve();
        });

        await entregar(antigos.map(c => c.category_id === '2' ? { ...c, category_id: '20' } : c));
        await waitFor(() => expect(document.querySelector('.livetv-categoria-titulo')).toBeNull());
        expect(anel()).toBe('Canal n1');
        await tecla('ArrowRight');
        expect(anel(), 'o D-pad da página voltou a mover o anel').toBe('Canal n2');
    });

    it('↑ na tela de carga e último canal longe do começo: a grade não nasce em branco', async () => {
        const todos = Array.from({ length: 1000 }, (_, i) => canal(i + 1));
        storage.setLastChannel(1000);
        let chegou!: (lista: LiveStream[]) => void;
        vi.spyOn(api, 'getLiveStreams').mockReturnValue(new Promise(resolve => { chegou = resolve; }));
        render(
            <FocusContext.Provider value={{ focusZone: 'content', setFocusZone }}>
                <LiveTV />
            </FocusContext.Provider>,
        );
        await tecla('ArrowUp');
        await act(async () => {
            chegou(todos);
            await Promise.resolve();
        });
        await waitFor(() => expect(document.querySelectorAll('.channel-card').length).toBeGreaterThan(0));
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); });
        expect(nomesDosCards()[0], 'a janela começa no topo, onde o ↓ da barra vai cair').toBe('Canal n1');
    });

    it('categorias de hoje vazias: o título não nasce sem nome, começando pelo separador', async () => {
        const antigos = [canal(1), canal(2, '2'), canal(3, '2')];
        const entregar = await segundaVisita(antigos, []);
        await escolherCategoria(3); // Esportes, pela lista guardada
        expect(document.querySelector('.livetv-categoria-titulo')?.textContent).toBe('Esportes · 2 canais');
        await entregar(antigos);
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); });
        const titulo = document.querySelector('.livetv-categoria-titulo')?.textContent;
        expect(titulo === undefined || !titulo.startsWith(' · ')).toBe(true);
    });
});

describe('T008 — o player recebe a própria lista do catálogo, sem cópia', () => {
    it('os canais do zapping são os mesmos objetos da grade', async () => {
        const canais = [canal(1), canal(2), canal(3)];
        await montar(canais);
        listasDoPlayer.length = 0;
        await tecla('Enter'); // ficha
        await tecla('Enter'); // Assistir
        await waitFor(() => expect(screen.getByTestId('player')).not.toBeNull());
        const lista = listasDoPlayer[listasDoPlayer.length - 1] as LiveStream[];
        expect(lista.map(c => c.stream_id)).toEqual([1, 2, 3]);
        expect(lista[0]).toBe(canais[0]);
    });
});
