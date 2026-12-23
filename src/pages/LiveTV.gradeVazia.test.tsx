// @vitest-environment jsdom
//
// T128 — A grade vazia da TV ao vivo sempre culpava a busca.
//
// Cinco filtros podem zerar a lista (🙈 modo ocultos, canais ocultos,
// categorias ocultas, 📅 só-EPG, ⭐ Favoritos/categoria) além da busca, mas a
// tela dizia sempre "Nenhum canal encontrado — Tente buscar por outro termo".
// O 📅 sobrevive ao desligar a TV: num provedor sem epg_channel_id, um 🔴
// deixava a TV ao vivo vazia pra sempre, com a busca em branco, e a única
// pista era mandar buscar outro termo.
//
// O teste monta a PÁGINA DE VERDADE e dirige pelo controle. Só a rede
// (API/EPG) e o player são dublês.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, waitFor, fireEvent } from '@testing-library/react';
import { installFakeStorage } from '../testing/fakeStorage';
import { api } from '../services/api';
import { epgService } from '../services/epgService';
import { storage } from '../services/storage';
import { hiddenChannels, hiddenCategories, liveToggles } from '../services/liveExtras';
import { FocusContext, type FocusZone } from '../contexts/FocusContext';
import type { LiveStream, Category } from '../types';

vi.mock('../components/VideoPlayer', () => ({
    VideoPlayer: (props: { title: string }) => <div data-testid="player">{props.title}</div>,
}));

import { LiveTV } from './LiveTV';

function canal(stream_id: number, name: string, epg: boolean): LiveStream {
    return {
        num: stream_id,
        name,
        stream_type: 'live',
        stream_id,
        stream_icon: '',
        // O provedor do defeito não preenche o epg_channel_id
        epg_channel_id: epg ? `epg.${stream_id}` : '',
        added: '',
        category_id: '1',
        custom_sid: '',
        tv_archive: 0,
        direct_source: '',
        tv_archive_duration: 0,
    };
}

const CATEGORIAS: Category[] = [{ category_id: '1', category_name: 'Variedades', parent_id: 0 }];

async function tecla(key: string) {
    await act(async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        await Promise.resolve();
    });
}

/** O que a grade vazia diz: [título, dica]; null se a grade tem canais. */
function avisoVazio(): [string, string] | null {
    const caixa = document.querySelector('.no-results');
    if (!caixa) return null;
    return [caixa.querySelector('p')?.textContent ?? '', caixa.querySelector('span')?.textContent ?? ''];
}

function cards(): number {
    return document.querySelectorAll('.channel-card').length;
}

async function montarPagina(canais: LiveStream[]) {
    vi.spyOn(api, 'getLiveStreams').mockResolvedValue(canais);
    render(
        <FocusContext.Provider value={{ focusZone: 'content', setFocusZone: vi.fn<(zone: FocusZone) => void>() }}>
            <LiveTV />
        </FocusContext.Provider>
    );
    // A CONDIÇÃO: a resposta da API deste teste já chegou e a página saiu do
    // carregando (grade com canais OU o aviso de vazia na tela)
    await waitFor(() => expect(api.getLiveStreams).toHaveBeenCalled());
    await waitFor(() => expect(cards() > 0 || avisoVazio() !== null).toBe(true));
}

/**
 * Escolhe a categoria pelo controle: ↑ cabeçalho, → menu, OK, ↓ × descidas, OK.
 * O menu lista Todos, ⭐ Favoritos e depois as do provedor (1 = ⭐ Favoritos).
 */
async function escolherCategoria(descidas = 1) {
    await tecla('ArrowUp');
    await tecla('ArrowRight');
    await tecla('Enter');
    await waitFor(() => expect(document.querySelector('.category-panel.open')).not.toBeNull());
    for (let i = 0; i < descidas; i++) await tecla('ArrowDown');
    await tecla('Enter');
    // O painel fecha no fim da animação (timer do menu); só aí a página volta
    // a ouvir o controle. Teto folgado pra máquina carregada.
    await waitFor(() => expect(document.querySelector('.category-panel')).toBeNull(), { timeout: 3000 });
    // O painel some da tela no timer do menu, FORA do act: o effect que religa
    // o controle da página pode rodar depois disso, e a tecla que chega antes
    // se perde (o 🔴 seguinte sumia ~1 em 7 rodadas). Espera a CONDIÇÃO: a
    // página responder de novo — ← leva o anel do menu (1) pra busca (0).
    for (let i = 0; i < 50 && !document.querySelector('.search-btn.tv-focused'); i++) {
        await tecla('ArrowLeft');
        if (!document.querySelector('.search-btn.tv-focused')) {
            await new Promise(resolve => setTimeout(resolve, 20));
        }
    }
    expect(document.querySelector('.search-btn.tv-focused')).not.toBeNull();
}

// O [título, dica] EXATO de cada motivo: as dicas de 🙈 dizem coisas opostas
// ("volta à lista normal" x "mostra os ocultos") e "categoria" casa com os dois
// títulos de categoria — só o texto inteiro separa um motivo do outro
const BUSCA: [string, string] = ['Nenhum canal encontrado', 'Tente buscar por outro termo'];
const SO_EPG: [string, string] = ['Nenhum canal com guia (EPG) aqui', 'O filtro 📅 só-EPG está ligado — 🔴 desliga'];
const SEM_FAVORITOS: [string, string] = ['Nenhum canal favorito', 'Em outra categoria, 🟡 favorita o canal focado'];
const SEM_OCULTOS: [string, string] = ['Nenhum canal oculto aqui', 'O 🙈 no topo volta à lista normal'];
const TUDO_OCULTO: [string, string] = ['Todos os canais estão ocultos', 'O 🙈 no topo mostra os ocultos'];
const CATEGORIAS_OCULTAS: [string, string] = ['Os canais estão em categorias ocultas', 'No menu de categorias, 🔵 mostra de novo'];
const CATEGORIA_VAZIA: [string, string] = ['Esta categoria está sem canais', 'Escolha outra no menu de categorias'];
const PROVEDOR: [string, string] = ['Nenhum canal ao vivo', 'O provedor não enviou canais para este perfil'];

/** Liga o 🙈 pelo controle: ↑ cabeçalho (busca), → até o 🙈 e OK. */
async function ligarModoOcultos() {
    // 0 busca, 1 menu, 2 🧬, 3 📅, 4 📊, 5 🎲, 6 🙈
    await tecla('ArrowUp');
    for (let i = 0; i < 6; i++) await tecla('ArrowRight');
    await tecla('Enter');
}

function buscar(texto: string) {
    fireEvent.change(document.querySelector('.search-input')!, { target: { value: texto } });
}

beforeEach(() => {
    // jsdom não implementa scrollIntoView; o menu de categorias chama ao abrir.
    if (!Element.prototype.scrollIntoView) {
        Element.prototype.scrollIntoView = function () { /* jsdom */ };
    }
    installFakeStorage();
    sessionStorage.clear();
    vi.spyOn(api, 'getLiveCategories').mockResolvedValue(CATEGORIAS);
    vi.spyOn(api, 'getLiveStreamUrl').mockImplementation(id => `http://provedor.invalid/live/${id}.ts`);
    vi.spyOn(epgService, 'getChannelEpg').mockResolvedValue({ now: null, next: null, programs: [] });
});

afterEach(async () => {
    cleanup();
    // A carga da página desmontada termina depois do cleanup e grava o cache
    // de boot; sem esperar, ela vazava pro armazenamento do próximo teste (#92)
    await new Promise(resolve => setTimeout(resolve, 0));
    vi.restoreAllMocks();
});

describe('TV ao vivo: a grade vazia diz QUAL filtro a esvaziou (T128)', () => {
    it('📅 ligado num provedor sem EPG: a tela aponta o 🔴, não a busca, e o 🔴 traz os canais de volta', async () => {
        // O 📅 ficou ligado de outra sessão (persistido)
        liveToggles.setOnlyWithEpg(true);
        await montarPagina([canal(1, 'Alfa', false), canal(2, 'Bravo', false)]);

        expect(avisoVazio()).toEqual(SO_EPG);

        // A dica é verdadeira: o 🔴 desliga o filtro e a grade volta
        await tecla('ColorF0Red');
        await waitFor(() => expect(cards()).toBe(2));
        expect(avisoVazio()).toBeNull();
        expect(liveToggles.getOnlyWithEpg()).toBe(false);
    });

    it('⭐ Favoritos sem nenhum favorito: fala dos favoritos e do 🟡, não da busca', async () => {
        await montarPagina([canal(1, 'Alfa', true), canal(2, 'Bravo', true)]);
        await waitFor(() => expect(cards()).toBe(2));
        await escolherCategoria();

        expect(avisoVazio()).toEqual(SEM_FAVORITOS);
    });

    it('⭐ Favoritos sem nenhum favorito e o 📅 ligado num provedor sem EPG: desligar o 📅 não resolve, a culpa continua dos favoritos', async () => {
        await montarPagina([canal(1, 'Alfa', false), canal(2, 'Bravo', false)]);
        await waitFor(() => expect(cards()).toBe(2));
        await escolherCategoria();
        expect(avisoVazio()).toEqual(SEM_FAVORITOS);

        // O 📅 zera a lista ANTES dos favoritos na cadeia, mas mandar desligar
        // o 📅 seria mentira: sem ele continua sem favorito nenhum
        await tecla('ColorF0Red');
        await waitFor(() => expect(liveToggles.getOnlyWithEpg()).toBe(true));
        expect(avisoVazio()).toEqual(SEM_FAVORITOS);
    });

    it('⭐ Favoritos COM favoritos sem EPG e o 📅 ligado: a culpa é do 📅, não "nenhum favorito"', async () => {
        storage.toggleFavorite({ id: '1', type: 'channel', title: 'Alfa' });
        liveToggles.setOnlyWithEpg(true);
        // Bravo tem EPG (a visão geral não fica vazia); o favorito Alfa não tem
        await montarPagina([canal(1, 'Alfa', false), canal(2, 'Bravo', true)]);
        await waitFor(() => expect(cards()).toBe(1));
        await escolherCategoria();

        expect(avisoVazio()).toEqual(SO_EPG);

        await tecla('ColorF0Red');
        await waitFor(() => expect(cards()).toBe(1));
        expect(document.querySelector('.channel-card .channel-name')?.textContent).toContain('Alfa');
    });

    it('modo 🙈 depois de desocultar o último canal: a tela aponta o 🙈, não a busca', async () => {
        hiddenChannels.toggle(1);
        await montarPagina([canal(1, 'Alfa', true), canal(2, 'Bravo', true)]);
        await waitFor(() => expect(cards()).toBe(1));

        await ligarModoOcultos();
        await waitFor(() => expect(document.querySelector('.channel-card .channel-name')?.textContent).toContain('Alfa'));

        // ↓ volta à grade e 🔵 desoculta o Alfa: o modo 🙈 fica sem nada
        await tecla('ArrowDown');
        await tecla('ColorF3Blue');
        await waitFor(() => expect(avisoVazio()).not.toBeNull());
        expect(avisoVazio()).toEqual(SEM_OCULTOS);

        // Nem a busca que não acha nada em lugar nenhum tira a culpa do modo
        // vazio (desligar o 🙈 também não resolve, e o modo é a 1ª etapa):
        // "todos os canais estão ocultos" seria mentira aqui
        buscar('zulu');
        await waitFor(() => expect((document.querySelector('.search-input') as HTMLInputElement).value).toBe('zulu'));
        expect(avisoVazio()).toEqual(SEM_OCULTOS);
    });

    it('modo 🙈 com uma busca que só acha canal visível: aponta o 🙈; busca que não acha nada em lugar nenhum: a busca', async () => {
        hiddenChannels.toggle(1);
        await montarPagina([canal(1, 'Alfa', true), canal(2, 'Bravo', true)]);
        await waitFor(() => expect(cards()).toBe(1));
        await ligarModoOcultos();
        await waitFor(() => expect(document.querySelector('.channel-card .channel-name')?.textContent).toContain('Alfa'));

        // Quem zera é a busca, mas o Bravo existe fora do modo 🙈
        buscar('bravo');
        await waitFor(() => expect(avisoVazio()).not.toBeNull());
        expect(avisoVazio()).toEqual(SEM_OCULTOS);

        // Sem canal nenhum com esse nome, desligar o 🙈 não adianta
        buscar('zulu');
        await waitFor(() => expect(avisoVazio()).toEqual(BUSCA));
    });

    it('todos os canais ocultos: diz que estão ocultos', async () => {
        hiddenChannels.toggle(1);
        hiddenChannels.toggle(2);
        await montarPagina([canal(1, 'Alfa', true), canal(2, 'Bravo', true)]);

        expect(avisoVazio()).toEqual(TUDO_OCULTO);
    });

    it('a única categoria está oculta: aponta o menu de categorias, e uma busca depois não troca o culpado', async () => {
        hiddenCategories.toggle('1');
        await montarPagina([canal(1, 'Alfa', true), canal(2, 'Bravo', true)]);

        expect(avisoVazio()).toEqual(CATEGORIAS_OCULTAS);

        // A busca vem DEPOIS na cadeia e roda sobre a lista já vazia: o
        // culpado continua sendo a etapa que zerou
        buscar('alfa');
        await waitFor(() => expect((document.querySelector('.search-input') as HTMLInputElement).value).toBe('alfa'));
        expect(avisoVazio()).toEqual(CATEGORIAS_OCULTAS);
    });

    it('categoria do provedor sem canais: diz que a categoria está vazia', async () => {
        vi.spyOn(api, 'getLiveCategories').mockResolvedValue([
            ...CATEGORIAS,
            { category_id: '2', category_name: 'Esportes', parent_id: 0 },
        ]);
        await montarPagina([canal(1, 'Alfa', true), canal(2, 'Bravo', true)]);
        await waitFor(() => expect(cards()).toBe(2));
        // Todos, ⭐ Favoritos, Variedades, Esportes
        await escolherCategoria(3);

        expect(avisoVazio()).toEqual(CATEGORIA_VAZIA);
    });

    it('modo 🙈 com o 📅 ligado e os ocultos sem EPG: a culpa é do 📅, que é o que ninguém vê ligado', async () => {
        hiddenChannels.toggle(1);
        liveToggles.setOnlyWithEpg(true);
        await montarPagina([canal(1, 'Alfa', false), canal(2, 'Bravo', true)]);
        await waitFor(() => expect(cards()).toBe(1));

        await ligarModoOcultos();
        await waitFor(() => expect(cards()).toBe(0));

        expect(avisoVazio()).toEqual(SO_EPG);
    });

    it('modo 🙈 e 📅 ligados, busca que só acharia canal visível SEM EPG: nenhum modo sozinho resolve, vale a busca', async () => {
        hiddenChannels.toggle(1);
        liveToggles.setOnlyWithEpg(true);
        await montarPagina([canal(1, 'Alfa', true), canal(2, 'Bravo', false), canal(3, 'Charlie', true)]);
        await waitFor(() => expect(cards()).toBe(1));
        await ligarModoOcultos();
        await waitFor(() => expect(document.querySelector('.channel-card .channel-name')?.textContent).toContain('Alfa'));

        // Desligar só o 🙈 (📅 esconde o Bravo) ou só o 📅 (🙈 esconde o
        // Bravo) não traz nada: apontar um dos dois seria mentira
        buscar('bravo');
        await waitFor(() => expect(avisoVazio()).not.toBeNull());
        expect(avisoVazio()).toEqual(BUSCA);
    });

    it('a busca que não acha nada continua pedindo outro termo', async () => {
        await montarPagina([canal(1, 'Alfa', true), canal(2, 'Bravo', true)]);
        await waitFor(() => expect(cards()).toBe(2));

        buscar('zulu');
        await waitFor(() => expect(avisoVazio()).not.toBeNull());
        expect(avisoVazio()).toEqual(BUSCA);
    });

    it('busca que só acharia um canal sem EPG, com o 📅 ligado: a culpa é do 📅', async () => {
        liveToggles.setOnlyWithEpg(true);
        await montarPagina([canal(1, 'Alfa', false), canal(2, 'Bravo', true)]);
        await waitFor(() => expect(cards()).toBe(1));

        buscar('alfa');
        await waitFor(() => expect(avisoVazio()).not.toBeNull());
        expect(avisoVazio()).toEqual(SO_EPG);
    });

    it('provedor sem canal ao vivo: diz que o provedor não enviou, não manda buscar outro termo', async () => {
        await montarPagina([]);

        expect(avisoVazio()).toEqual(PROVEDOR);
    });
});
