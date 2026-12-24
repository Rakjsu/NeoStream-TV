// @vitest-environment jsdom
//
// #41 Favoritos e Minha Lista abriam o filme sem conferir se a versão em que a
// pessoa parou ainda existe no provedor (a Home e Filmes já conferiam). Sumiu:
// toca a versão principal do grupo, com o nome e o container dele. Existe: não
// troca por queda. Sem versão salva: nada é baixado.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act, waitFor } from '@testing-library/react';
import { installFakeStorage } from '../testing/fakeStorage';
import { api } from '../services/api';
import { storage } from '../services/storage';
import { progressService } from '../services/progressService';
import { FocusContext } from '../contexts/FocusContext';
import type { VODStream } from '../types';

const player = vi.hoisted(() => ({ props: null as null | Record<string, unknown> }));
vi.mock('../components/MoviePlayer', () => ({
    MoviePlayer: (props: Record<string, unknown>) => { player.props = props; return <div data-testid="player" />; },
}));
vi.mock('../components/ContentDetailModal', () => ({
    ContentDetailModal: (props: { onPlay: (...a: unknown[]) => unknown; onClose: () => void }) => (
        <div>
            <button data-testid="assistir" onClick={() => { void props.onPlay(undefined, undefined, { info: null, vale: () => true }); }} />
            <button data-testid="fechar" onClick={() => props.onClose()} />
        </div>
    ),
}));

import { Favorites } from './Favorites';
import { MyList } from './MyList';

const grupo = { stream_id: 1, name: 'Duna 4K', category_id: '1', container_extension: 'mkv' } as unknown as VODStream;
const tecla = (key: string) => act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); });
const tela = (el: React.ReactElement) => render(
    <FocusContext.Provider value={{ focusZone: 'content', setFocusZone: () => { /* não interessa */ } }}>{el}</FocusContext.Provider>
);
const espera = (ms = 0) => act(() => new Promise<void>(r => setTimeout(r, ms)));

function salvarVersao(streamId: number) {
    progressService.saveMovie({
        id: '1', name: 'Duna LEG', container: 'mp4', time: 600, duration: 6000,
        streamId, grupoName: 'Duna 4K', grupoContainer: 'mkv',
    });
}

beforeEach(() => {
    installFakeStorage();
    player.props = null;
    Element.prototype.scrollIntoView = function () { /* jsdom */ };
    storage.addFavorite({ id: '1', type: 'movie', title: 'Duna LEG', container: 'mp4' });
    storage.addWatchLater({ id: '1', type: 'movie', title: 'Duna LEG', container: 'mp4' });
});
afterEach(async () => { cleanup(); await new Promise(r => setTimeout(r, 0)); vi.restoreAllMocks(); });

const casos: Array<[string, () => React.ReactElement, () => void]> = [
    ['Favoritos', () => <Favorites />, () => { tecla('Enter'); }],
    ['Minha Lista', () => <MyList />, () => { tecla('Enter'); }],
];

describe.each(casos)('%s: versão salva do filme', (_nome, pagina, abrir) => {
    async function assistir() {
        tela(pagina());
        abrir();
        await waitFor(() => expect(document.querySelector('[data-testid="assistir"]')).not.toBeNull());
        act(() => { (document.querySelector('[data-testid="assistir"]') as HTMLElement).click(); });
        await waitFor(() => expect(player.props).not.toBeNull());
        await espera(0);
    }

    it('a versão salva sumiu do provedor: toca o grupo, com o nome e o container dele', async () => {
        salvarVersao(5);
        vi.spyOn(api, 'getVODStreams').mockResolvedValue([grupo]);
        await assistir();
        expect(player.props).toMatchObject({ movieId: '1', title: 'Duna 4K', container: 'mkv', streamId: 1 });
    });

    it('a versão salva existe: o player não a troca por queda', async () => {
        salvarVersao(5);
        vi.spyOn(api, 'getVODStreams').mockResolvedValue([grupo, { ...grupo, stream_id: 5, name: 'Duna LEG' } as unknown as VODStream]);
        await assistir();
        expect(player.props).toMatchObject({ movieId: '1', versaoConfirmada: true });
        expect(player.props?.streamId).toBeUndefined();
    });

    it('sem versão salva, não baixa a lista', async () => {
        const lista = vi.spyOn(api, 'getVODStreams').mockResolvedValue([grupo]);
        await assistir();
        expect(lista).not.toHaveBeenCalled();
        expect(player.props).toMatchObject({ movieId: '1', title: 'Duna LEG', container: 'mp4' });
    });
});

describe.each(casos)('%s: lista do provedor demorando', (_nome, pagina) => {
    const pendente = () => {
        let chegar: (l: VODStream[]) => void = () => { /* trocado abaixo */ };
        const lista = new Promise<VODStream[]>(r => { chegar = r; });
        vi.spyOn(api, 'getVODStreams').mockReturnValue(lista);
        return chegar;
    };
    async function abrirFicha() {
        tela(pagina());
        tecla('Enter');
        await waitFor(() => expect(document.querySelector('[data-testid="assistir"]')).not.toBeNull());
    }

    it('Voltar da ficha cancela: a lista que chega depois não abre o player sozinha', async () => {
        salvarVersao(5);
        const chegar = pendente();
        await abrirFicha();
        act(() => { (document.querySelector('[data-testid="assistir"]') as HTMLElement).click(); });
        act(() => { (document.querySelector('[data-testid="fechar"]') as HTMLElement).click(); });
        chegar([grupo]);
        await espera(10);
        expect(player.props).toBeNull();
    });

    it('lista que não chega em 3 s: abre com a versão principal em vez de esperar', async () => {
        salvarVersao(5);
        pendente();
        await abrirFicha();
        vi.useFakeTimers({ toFake: ['setTimeout'] });
        try {
            act(() => { (document.querySelector('[data-testid="assistir"]') as HTMLElement).click(); });
            await act(async () => { await vi.advanceTimersByTimeAsync(3100); });
        } finally { vi.useRealTimers(); }
        expect(player.props).toMatchObject({ movieId: '1' });
    });
});

describe('Minha Lista: 🟢 com a lista do provedor demorando', () => {
    it('mostra "Abrindo", ignora as setas e o Voltar cancela', async () => {
        salvarVersao(5);
        storage.addWatchLater({ id: '9', type: 'movie', title: 'Outro Filme' });
        let chegar: (l: VODStream[]) => void = () => { /* trocado abaixo */ };
        vi.spyOn(api, 'getVODStreams').mockReturnValue(new Promise<VODStream[]>(r => { chegar = r; }));
        tela(<MyList />);
        tecla('ColorF1Green');
        await waitFor(() => expect(document.body.textContent).toContain('Abrindo'));
        const focoAntes = document.querySelector('.tv-focused')?.textContent;
        tecla('ArrowRight');
        tecla('ColorF1Green');
        expect(document.querySelector('.tv-focused')?.textContent).toBe(focoAntes);
        tecla('Backspace');
        expect(document.body.textContent).not.toContain('Abrindo');
        chegar([grupo]);
        await espera(10);
        expect(player.props).toBeNull();
    });
});
