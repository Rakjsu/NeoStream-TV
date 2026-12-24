// @vitest-environment jsdom
//
// #55 No Kids com PIN, o que o adulto ocultou não volta sem o PIN: nem pelo 🙈
// do topo, nem por "Mostrar" na ficha, nem pelo 🔵 do card, nem pelo menu de
// categorias. Ocultar continua livre. Painéis e busca global também não
// mostram o que está oculto. Perfil adulto segue como sempre foi.
//
// A página roda DE VERDADE e tudo sai pelo controle; só a rede e o player são dublês.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, screen, waitFor } from '@testing-library/react';
import { installFakeStorage } from '../testing/fakeStorage';
import { api } from '../services/api';
import { storage } from '../services/storage';
import { epgService } from '../services/epgService';
import { parentalService } from '../services/parentalService';
import { hiddenChannels, hiddenCategories } from '../services/liveExtras';
import { clearSearchCatalogCache, loadSearchCatalog } from '../services/searchCatalog';
import { reminderService } from '../services/reminderService';
import { FocusContext } from '../contexts/FocusContext';
import type { LiveStream, Category } from '../types';

const dublê = vi.hoisted(() => ({
    onSwitchChannel: undefined as undefined | ((id: number) => void),
}));
vi.mock('../components/VideoPlayer', () => ({
    VideoPlayer: (props: { title: string; onSwitchChannel?: (id: number) => void }) => {
        dublê.onSwitchChannel = props.onSwitchChannel;
        return <div data-testid="player">{props.title}</div>;
    },
}));

import { LiveTV } from './LiveTV';

function canal(id: number, name: string, categoria = '1'): LiveStream {
    return {
        num: id, name, stream_type: 'live', stream_id: id, stream_icon: '', epg_channel_id: '', added: '',
        category_id: categoria, custom_sid: '', tv_archive: 0, direct_source: '', tv_archive_duration: 0,
    };
}
const CATEGORIAS: Category[] = [
    { category_id: '1', category_name: 'Infantil', parent_id: 0 },
    { category_id: '2', category_name: 'Desenhos', parent_id: 0 },
];
const CANAIS = [canal(1, 'Canal Alfa'), canal(2, 'Canal Bravo'), canal(3, 'Canal Charlie', '2')];

function perfil(kids: boolean) {
    localStorage.setItem('neostream_tv_profiles', JSON.stringify({
        profiles: [{ id: 'p', name: 'P', isKids: kids, avatar: 'a', createdAt: '' }], activeProfileId: 'p',
    }));
}
function tecla(key: string) {
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); });
}
async function assentar() { await act(async () => { await Promise.resolve(); }); }
async function abrir() {
    vi.spyOn(api, 'getLiveStreams').mockResolvedValue(CANAIS);
    vi.spyOn(api, 'getLiveCategories').mockResolvedValue(CATEGORIAS);
    vi.spyOn(epgService, 'getChannelEpg').mockResolvedValue({ now: null, next: null, programs: [] });
    render(
        <FocusContext.Provider value={{ focusZone: 'content', setFocusZone: () => { /* não interessa */ } }}>
            <LiveTV />
        </FocusContext.Provider>
    );
    await screen.findByText('Canal Alfa');
    await assentar();
}
const nomesNaGrade = () => Array.from(document.querySelectorAll('.channel-card .channel-name')).map(n => n.textContent?.trim());
const pedindoPin = () => !!document.querySelector('.pin-dot');
async function digitarPin(pin: string) {
    for (const d of pin) tecla(d);
    await act(async () => { await new Promise(r => setTimeout(r, 20)); });
}

beforeEach(async () => {
    installFakeStorage();
    sessionStorage.clear();
    Element.prototype.scrollIntoView = function () { /* jsdom */ };
    clearSearchCatalogCache();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('Kids com PIN: ocultos só voltam com o PIN (#55)', () => {
    beforeEach(async () => {
        perfil(true);
        await parentalService.set('1234');
        hiddenChannels.toggle(2);
    });

    it('o 🙈 do topo pede o PIN e só então mostra a lista dos ocultos', async () => {
        await abrir();
        expect(nomesNaGrade()).toEqual(['Canal Alfa', 'Canal Charlie']);
        // busca, menu, variantes, só-EPG, guia, aleatório, 🙈
        tecla('ArrowUp');
        for (let i = 0; i < 6; i++) tecla('ArrowRight');
        tecla('Enter');
        await assentar();
        expect(pedindoPin()).toBe(true);
        expect(nomesNaGrade()).toEqual(['Canal Alfa', 'Canal Charlie']);

        await digitarPin('1234');
        expect(pedindoPin()).toBe(false);
        expect(nomesNaGrade()).toEqual(['Canal Bravo']);
    });

    it('PIN errado não abre a lista dos ocultos', async () => {
        await abrir();
        tecla('ArrowUp');
        for (let i = 0; i < 6; i++) tecla('ArrowRight');
        tecla('Enter');
        await assentar();
        await digitarPin('9999');
        expect(nomesNaGrade()).toEqual(['Canal Alfa', 'Canal Charlie']);
    });

    it('🔵 no card OCULTA sem PIN', async () => {
        await abrir();
        tecla('ColorF3Blue');
        await assentar();
        expect(pedindoPin()).toBe(false);
        expect([...hiddenChannels.get()].sort()).toEqual([1, 2]);
    });

    it('"Mostrar" na ficha do canal oculto pede o PIN (🔵 na grade dos ocultos também)', async () => {
        await abrir();
        tecla('ArrowUp');
        for (let i = 0; i < 6; i++) tecla('ArrowRight');
        tecla('Enter');
        await digitarPin('1234');
        tecla('ArrowDown'); // foco na grade
        tecla('ColorF3Blue'); // 🔵 no canal oculto = mostrar
        await assentar();
        expect(pedindoPin()).toBe(true);
        expect(hiddenChannels.get().has(2)).toBe(true);
        await digitarPin('1234');
        expect(hiddenChannels.get().has(2)).toBe(false);
    });

    it('categoria oculta: abrir pelo menu pede o PIN', async () => {
        hiddenCategories.toggle('2');
        await abrir();
        expect(nomesNaGrade()).toEqual(['Canal Alfa']);
        tecla('ArrowUp');
        tecla('ArrowRight');
        tecla('Enter'); // abre o menu
        await assentar();
        // Todos, Favoritos, Infantil, Desenhos
        for (let i = 0; i < 3; i++) tecla('ArrowDown');
        tecla('Enter');
        await assentar();
        expect(pedindoPin()).toBe(true);
        await digitarPin('1234');
        await waitFor(() => expect(nomesNaGrade()).toEqual(['Canal Charlie']));
    });

    it('o 🔴 do player (canal anterior) não volta ao canal oculto', async () => {
        await abrir();
        tecla('Enter'); tecla('Enter'); // ficha e Assistir: Canal Alfa
        await assentar();
        expect(screen.getByTestId('player').textContent).toBe('Canal Alfa');
        act(() => dublê.onSwitchChannel!(2)); // o que o 🔴 faz com o canal oculto no histórico
        await assentar();
        expect(screen.getByTestId('player').textContent).toBe('Canal Alfa');
        // e um canal liberado continua trocando
        act(() => dublê.onSwitchChannel!(3));
        await assentar();
        expect(screen.getByTestId('player').textContent).toBe('Canal Charlie');
    });

    it('lembrete NO AR de canal oculto não toca pelo painel ⏰', async () => {
        reminderService.toggle({ streamId: 2, channelName: 'Canal Bravo', programTitle: 'Jogo', startMs: Date.now() - 2 * 60_000 });
        await abrir();
        tecla('ArrowUp');
        for (let i = 0; i < 7; i++) tecla('ArrowRight'); // ...🙈, ⏰
        tecla('Enter'); // abre o painel
        await assentar();
        tecla('Enter');
        await assentar();
        expect(screen.queryByTestId('player')).toBeNull();
    });

    it('com um aviso por cima (zona overlay), as teclas não chegam ao PIN', async () => {
        vi.spyOn(api, 'getLiveStreams').mockResolvedValue(CANAIS);
        vi.spyOn(api, 'getLiveCategories').mockResolvedValue(CATEGORIAS);
        vi.spyOn(epgService, 'getChannelEpg').mockResolvedValue({ now: null, next: null, programs: [] });
        const ui = (zona: 'content' | 'overlay') => (
            <FocusContext.Provider value={{ focusZone: zona, setFocusZone: () => { /* não interessa */ } }}>
                <LiveTV />
            </FocusContext.Provider>
        );
        const { rerender } = render(ui('content'));
        await screen.findByText('Canal Alfa');
        await assentar();
        tecla('ArrowUp');
        for (let i = 0; i < 6; i++) tecla('ArrowRight');
        tecla('Enter');
        await assentar();
        expect(pedindoPin()).toBe(true);
        rerender(ui('overlay'));
        tecla('Enter');
        tecla('Backspace');
        await assentar();
        expect(pedindoPin()).toBe(true);
        expect(document.querySelectorAll('.pin-dot.filled').length).toBe(0);
    });

    it('ocultar na ficha fecha a ficha: o canal recém-oculto não toca sem PIN', async () => {
        await abrir();
        tecla('Enter'); // ficha do Canal Alfa
        await assentar();
        expect(document.querySelector('.preview-details')).not.toBeNull();
        tecla('ColorF3Blue');
        await assentar();
        expect([...hiddenChannels.get()].sort()).toEqual([1, 2]);
        expect(document.querySelector('.preview-details')).toBeNull();
        tecla('Enter'); // agora é a ficha do Charlie, não o player do Alfa
        await assentar();
        expect(screen.queryByTestId('player')).toBeNull();
    });

    it.each([['FHD', 2], ['FHD H265', 3]])('ocultar o card %s leva junto a outra cópia (a grade mostra o H265 como outro card)', async (_card, setas) => {
        CANAIS.push(canal(11, 'Canal Zulu FHD'), canal(12, 'Canal Zulu SD'), canal(13, 'Canal Zulu FHD H265'), canal(14, 'Canal Zulu 2 FHD'));
        try {
            await abrir();
            expect(nomesNaGrade().filter(n => n?.includes('Zulu'))).toEqual(['Canal Zulu FHD', 'Canal Zulu FHD H265', 'Canal Zulu 2 FHD']);
            for (let i = 0; i < setas; i++) tecla('ArrowRight');
            tecla('ColorF3Blue');
            await assentar();
            // o 2 já estava oculto antes
            expect([...hiddenChannels.get()].sort((a, b) => a - b)).toEqual([2, 11, 12, 13]);
            expect(nomesNaGrade().filter(n => n?.includes('Zulu'))).toEqual(['Canal Zulu 2 FHD']);
        } finally {
            CANAIS.splice(3);
        }
    });

    it('ocultar a categoria aberta leva para Todos: a grade dela não fica na tela', async () => {
        await abrir();
        tecla('ArrowUp');
        tecla('ArrowRight');
        tecla('Enter'); // menu de categorias
        await assentar();
        tecla('ArrowDown'); tecla('ArrowDown');
        tecla('Enter'); // Infantil
        await assentar();
        expect(nomesNaGrade()).toEqual(['Canal Alfa']);
        await act(async () => { await new Promise(r => setTimeout(r, 400)); }); // o menu termina de fechar
        tecla('ArrowUp'); // o topo lembra o botão do menu
        tecla('Enter');
        await assentar();
        tecla('ColorF3Blue'); // oculta a categoria sob o foco
        await assentar();
        expect(hiddenCategories.get().has('1')).toBe(true);
        tecla('Escape');
        await assentar();
        expect(nomesNaGrade()).toEqual(['Canal Charlie']);
    });

    it('o painel ⭐ Agora não traz canal oculto', async () => {
        storage.toggleFavorite({ id: '2', type: 'channel', title: 'Canal Bravo' });
        storage.toggleFavorite({ id: '1', type: 'channel', title: 'Canal Alfa' });
        await abrir();
        tecla('ArrowUp');
        for (let i = 0; i < 7; i++) tecla('ArrowRight'); // ...🙈, ⭐ Agora
        tecla('Enter');
        await assentar();
        const nomes = Array.from(document.querySelectorAll('.fav-now-name')).map(n => n.textContent);
        expect(nomes).toEqual(['Canal Alfa']);
    });

    it('a busca global não acha canal oculto, nem de categoria oculta', async () => {
        hiddenCategories.toggle('2');
        vi.spyOn(api, 'getLiveStreams').mockResolvedValue(CANAIS);
        vi.spyOn(api, 'getLiveCategories').mockResolvedValue(CATEGORIAS);
        vi.spyOn(api, 'getVODStreams').mockResolvedValue([]);
        vi.spyOn(api, 'getSeries').mockResolvedValue([]);
        vi.spyOn(api, 'getVodCategories').mockResolvedValue([]);
        vi.spyOn(api, 'getSeriesCategories').mockResolvedValue([]);
        const dados = await loadSearchCatalog();
        expect(dados.channels.map(c => c.name)).toEqual(['Canal Alfa']);
    });
});

describe('Kids sem PIN e perfil adulto: nada muda', () => {
    it('adulto com PIN: o 🙈 abre direto', async () => {
        perfil(false);
        await parentalService.set('1234');
        hiddenChannels.toggle(2);
        await abrir();
        tecla('ArrowUp');
        for (let i = 0; i < 6; i++) tecla('ArrowRight');
        tecla('Enter');
        await assentar();
        expect(pedindoPin()).toBe(false);
        expect(nomesNaGrade()).toEqual(['Canal Bravo']);
    });
});

