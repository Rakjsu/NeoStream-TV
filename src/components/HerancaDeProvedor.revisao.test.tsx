// @vitest-environment jsdom
//
// A pergunta de trazer dados depois da revisão: quem usava duas playlists antes da
// separação não lê "não tem nada seu" nem o conselho de responder Não, e o "sim"
// que corta listas no teto avisa em vez de fechar calado.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent, act, screen } from '@testing-library/react';
import { HerancaDeProvedor } from './HerancaDeProvedor';
import { playlistService } from '../services/playlistService';
import { storage } from '../services/storage';
import { garantirDonoDosDados, scopedKey, adiarHeranca, aceitarHerancaComResumo } from '../services/profileScope';

const tecla = (keyCode: number) => act(async () => { fireEvent.keyDown(window, { key: 'Unidentified', keyCode }); });

beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('dado de antes da separação (duas playlists com tudo junto)', () => {
    function tvAntiga() {
        const url = (u: string) => ({ alias: u, addedAt: 1, url: `http://${u}.tv`, username: 'u', password: 'p' });
        localStorage.setItem('neostream_playlists', JSON.stringify({
            activeId: 'a', playlists: [{ id: 'a', ...url('a') }, { id: 'b', ...url('b') }],
        }));
        localStorage.setItem('neostream_credentials', JSON.stringify({ url: 'http://a.tv', username: 'u', password: 'p' }));
        localStorage.setItem('neostream_favorites', JSON.stringify([{ id: '901', type: 'channel', title: 'SporTV do B' }]));
        garantirDonoDosDados();
        playlistService.setActive('b');
    }

    it('o texto explica a mudança em vez de dizer "nada seu" e de aconselhar Não', async () => {
        tvAntiga();
        render(<HerancaDeProvedor onDone={() => { /* nada */ }} />);
        expect(screen.getByText(/Antes desta versão os favoritos eram os mesmos para todas as suas playlists/)).toBeTruthy();
        expect(screen.getByText(/Trazer uma cópia/)).toBeTruthy();
        expect(screen.queryByText(/ainda não tem nada seu/)).toBeNull();
        expect(screen.queryByText(/escolha Não/)).toBeNull();
    });

    it('o Sim devolve o favorito do B', async () => {
        tvAntiga();
        const onDone = vi.fn();
        render(<HerancaDeProvedor onDone={onDone} />);
        await tecla(37); // ← : "Trazer tudo"
        await tecla(13);
        expect(onDone).toHaveBeenCalledWith(true);
        expect(storage.getFavorites().map(f => f.id)).toEqual(['901']);
    });

    it('um provedor adicionado depois da atualização recebe o texto normal, com o conselho do Não', () => {
        tvAntiga();
        const C = { url: 'http://c.tv', username: 'u', password: 'p' };
        storage.saveCredentials(C);
        playlistService.registerFromLogin(C);
        render(<HerancaDeProvedor onDone={() => { /* nada */ }} />);
        expect(screen.queryByText(/Antes desta versão/)).toBeNull();
        expect(screen.getByText(/escolha Não/)).toBeTruthy();
    });

    it('três playlists antigas, Sim no B: a terceira ainda lê o texto do legado', () => {
        const u = (n: string) => ({ id: n, alias: n, addedAt: 1, url: `http://${n}.tv`, username: 'u', password: 'p' });
        localStorage.setItem('neostream_playlists', JSON.stringify({ activeId: 'a', playlists: [u('a'), u('b'), u('c')] }));
        localStorage.setItem('neostream_credentials', JSON.stringify({ url: 'http://a.tv', username: 'u', password: 'p' }));
        localStorage.setItem('neostream_favorites', JSON.stringify([{ id: '901', type: 'channel', title: 'SporTV' }]));
        garantirDonoDosDados();
        playlistService.setActive('b');
        expect(aceitarHerancaComResumo().ok).toBe(true);
        playlistService.setActive('c');
        render(<HerancaDeProvedor onDone={() => { /* nada */ }} />);
        expect(screen.getByText(/Antes desta versão os favoritos eram os mesmos/)).toBeTruthy();
        expect(screen.queryByText(/escolha Não/)).toBeNull();
    });

    it('provedor que só mudou de endereço (sem legado) segue com o texto de sempre', () => {
        const A = { url: 'http://a.tv', username: 'u', password: 'p' };
        storage.saveCredentials(A);
        playlistService.registerFromLogin(A);
        garantirDonoDosDados();
        storage.addFavorite({ id: '120', type: 'channel', title: 'Globo' });
        const B = { url: 'http://b.tv', username: 'u', password: 'p' };
        storage.saveCredentials(B);
        playlistService.registerFromLogin(B);
        render(<HerancaDeProvedor onDone={() => { /* nada */ }} />);
        expect(screen.getByText(/ainda não tem nada seu/)).toBeTruthy();
        expect(screen.getByText(/escolha Não/)).toBeTruthy();
    });
});

describe('listas que não cabem', () => {
    const lista = (id: string) => ({ id, nome: `Lista ${id}`, criadaEm: 1, itens: [] });

    it('o OK de "Trazer tudo" mostra quantas ficaram de fora e só fecha no OK seguinte', async () => {
        const A = { url: 'http://a.tv', username: 'u', password: 'p' };
        storage.saveCredentials(A);
        playlistService.registerFromLogin(A);
        garantirDonoDosDados();
        localStorage.setItem('neostream_lists', JSON.stringify(Array.from({ length: 8 }, (_, i) => lista(`a${i}`))));
        const B = { url: 'http://a2.tv', username: 'u', password: 'p' };
        storage.saveCredentials(B);
        playlistService.registerFromLogin(B);
        adiarHeranca();
        localStorage.setItem(scopedKey('neostream_lists'), JSON.stringify(Array.from({ length: 8 }, (_, i) => lista(`b${i}`))));

        const onDone = vi.fn();
        render(<HerancaDeProvedor onDone={onDone} />);
        await tecla(37);
        await tecla(13);
        expect(onDone).not.toHaveBeenCalled();
        expect(screen.getByText(/4 listas não couberam/)).toBeTruthy();
        expect(screen.getByText(/apague uma lista que você criou neste provedor/)).toBeTruthy();

        await tecla(13);
        expect(onDone).toHaveBeenCalledWith(true);
    });
});
