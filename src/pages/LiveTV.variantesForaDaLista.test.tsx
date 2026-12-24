// @vitest-environment jsdom
//
// Sobras da ficha com qualidades (FHD/HD/SD), todas com a página montada e o
// controle remoto:
//  - O Guia abria na linha errada depois de tocar uma qualidade pela ficha.
//  - A queda automática para uma qualidade que a lista filtrada não tem deixava
//    o CH± partindo do começo da lista e a ficha sem botões de qualidade.
//  - 🔵 em ⭐ Favoritos (só a FHD à vista) escondia só a FHD.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, screen } from '@testing-library/react';
import { installFakeStorage } from '../testing/fakeStorage';
import { api } from '../services/api';
import { storage } from '../services/storage';
import { epgService } from '../services/epgService';
import { hiddenChannels, hiddenCategories } from '../services/liveExtras';
import { FocusContext } from '../contexts/FocusContext';
import type { LiveStream, Category } from '../types';

const dublê = vi.hoisted(() => ({
    onStreamFailed: undefined as undefined | (() => void),
    onClose: undefined as undefined | (() => void),
    currentChannelId: undefined as undefined | number,
}));

vi.mock('../components/VideoPlayer', () => ({
    VideoPlayer: (props: { title: string; onStreamFailed?: () => void; onClose?: () => void; currentChannelId?: number }) => {
        dublê.onStreamFailed = props.onStreamFailed;
        dublê.onClose = props.onClose;
        dublê.currentChannelId = props.currentChannelId;
        return <div data-testid="player">{props.title}</div>;
    },
}));

import { LiveTV } from './LiveTV';

function canal(stream_id: number, name: string, category_id = '1'): LiveStream {
    return {
        num: stream_id, name, stream_type: 'live', stream_id, stream_icon: '', epg_channel_id: `epg.${stream_id}`, added: '',
        category_id, custom_sid: '', tv_archive: 0, direct_source: '', tv_archive_duration: 0,
    };
}
const CATEGORIAS: Category[] = [
    { category_id: '1', category_name: 'Esportes', parent_id: 0 },
    { category_id: '2', category_name: 'Outra região', parent_id: 0 },
];

function tecla(key: string) {
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); });
}
async function assentar() { await act(async () => { await Promise.resolve(); }); }
async function abrir(canais: LiveStream[], primeiroCard: string) {
    vi.spyOn(api, 'getLiveStreams').mockResolvedValue(canais);
    vi.spyOn(api, 'getLiveCategories').mockResolvedValue(CATEGORIAS);
    vi.spyOn(api, 'getLiveStreamUrl').mockImplementation(id => `http://provedor.invalid/live/${id}.ts`);
    vi.spyOn(epgService, 'getChannelEpg').mockResolvedValue({ now: null, next: null, programs: [] });
    vi.spyOn(epgService, 'getDayEpg').mockResolvedValue([]);
    render(
        <FocusContext.Provider value={{ focusZone: 'content', setFocusZone: () => { /* não interessa */ } }}>
            <LiveTV />
        </FocusContext.Provider>
    );
    await screen.findByText(primeiroCard);
    await assentar();
}
const botoesDeQualidade = () => document.querySelectorAll('.variant-btn').length;

beforeEach(() => {
    installFakeStorage();
    sessionStorage.clear();
    Element.prototype.scrollIntoView = function () { /* jsdom */ };
    dublê.onStreamFailed = undefined;
    dublê.onClose = undefined;
    dublê.currentChannelId = undefined;
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('Guia depois de tocar uma qualidade pela ficha', () => {
    it('abre na linha do canal (o grupo), não na primeira da lista', async () => {
        await abrir([canal(10, 'Alfa'), canal(11, 'Bravo'), canal(1, 'ESPN FHD'), canal(2, 'ESPN HD'), canal(3, 'ESPN SD'), canal(4, 'Globo')], 'Alfa');
        tecla('ArrowRight'); tecla('ArrowRight'); // Alfa, Bravo, ESPN
        tecla('Enter'); // ficha
        await assentar();
        for (let i = 0; i < 6; i++) tecla('ArrowRight'); // Assistir, Favoritar, Ocultar, Agenda, FHD, HD, SD
        tecla('Enter');
        expect(screen.getByTestId('player').textContent).toBe('ESPN SD');
        act(() => dublê.onClose!());
        await assentar();

        // Guia: topo da página, busca → menu → 🧬 → 📅 → 📊
        tecla('ArrowUp'); tecla('ArrowUp'); // a ficha segue aberta; sobe até a barra
        for (let i = 0; i < 4; i++) tecla('ArrowRight');
        tecla('Enter');
        await assentar();

        const focada = document.querySelector('.epgrid-row.is-focused-row .epgrid-channel-name')?.textContent;
        expect(focada).toBe('ESPN FHD');
    });
});

describe('queda automática para qualidade fora da lista filtrada', () => {
    const catalogo = [canal(1, 'Alfa'), canal(2, 'Bravo'), canal(3, 'ESPN FHD'), canal(5, 'Globo'), canal(4, 'ESPN HD', '2')];

    async function caiParaHD() {
        await abrir(catalogo, 'Alfa');
        // categoria Esportes (id 1) aberta: o menu tem Todos, Favoritos, Esportes, Outra região
        tecla('ArrowUp'); tecla('ArrowRight'); tecla('Enter');
        await assentar();
        tecla('ArrowDown'); tecla('ArrowDown'); tecla('Enter');
        await act(async () => { await new Promise(r => setTimeout(r, 400)); });
        expect(document.querySelectorAll('.channel-card').length).toBe(4);
        // ESPN FHD é o 3º card
        tecla('ArrowRight'); tecla('ArrowRight');
        tecla('Enter'); tecla('Enter'); // ficha e Assistir
        await assentar();
        expect(screen.getByTestId('player').textContent).toBe('ESPN FHD');
        act(() => dublê.onStreamFailed!());
        await assentar();
        expect(screen.getByTestId('player').textContent).toBe('ESPN HD');
    }

    it('o CH± do player parte da vizinhança da ESPN: o id atual está na lista', async () => {
        await caiParaHD();
        expect(dublê.currentChannelId).toBe(3);
    });

    it('o Guia abre na linha da ESPN, não na primeira', async () => {
        await caiParaHD();
        act(() => dublê.onClose!());
        await assentar();
        tecla('ArrowUp'); tecla('ArrowUp'); // ...até o cabeçalho (menu)
        for (let i = 0; i < 3; i++) tecla('ArrowRight'); // 🧬, 📅, 📊
        tecla('Enter');
        await assentar();
        expect(document.querySelector('.epgrid-row.is-focused-row .epgrid-channel-name')?.textContent).toBe('ESPN FHD');
    });

    it('ao fechar, a ficha da ESPN HD ainda tem os botões de qualidade', async () => {
        await caiParaHD();
        act(() => dublê.onClose!());
        await assentar();
        expect(botoesDeQualidade()).toBe(2);
    });
});

describe('ocultar com a lista mostrando só parte das qualidades', () => {
    it('em ⭐ Favoritos só com a FHD, 🔵 oculta o grupo inteiro', async () => {
        storage.toggleFavorite({ id: '1', type: 'channel', title: 'ESPN FHD' });
        await abrir([canal(1, 'ESPN FHD'), canal(2, 'ESPN HD'), canal(3, 'ESPN SD'), canal(4, 'Globo')], 'ESPN FHD');
        tecla('ArrowUp'); tecla('ArrowRight'); tecla('Enter'); // menu
        await assentar();
        tecla('ArrowDown'); tecla('Enter'); // ⭐ Favoritos
        await act(async () => { await new Promise(r => setTimeout(r, 400)); });
        expect(document.querySelectorAll('.channel-card').length).toBe(1);
        tecla('ArrowDown');
        tecla('ColorF3Blue');
        await assentar();
        expect([...hiddenChannels.get()].sort()).toEqual([1, 2, 3]);
    });
});

describe('qualidade de categoria oculta não aparece na ficha', () => {
    it('a ficha da ESPN FHD não oferece a ESPN HD que está numa categoria oculta', async () => {
        hiddenCategories.toggle('2');
        await abrir([canal(1, 'Alfa'), canal(2, 'ESPN FHD'), canal(3, 'ESPN HD', '2')], 'Alfa');
        tecla('ArrowRight');
        tecla('Enter'); // ficha da ESPN FHD
        await assentar();
        expect(botoesDeQualidade()).toBe(0);
    });
});
