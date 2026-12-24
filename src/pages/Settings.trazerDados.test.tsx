// @vitest-environment jsdom
//
// Caminho de volta da pergunta "Trazer favoritos e progresso?": quem respondeu
// Não (um OK a mais, ou a origem errada) ainda alcança o dado do outro provedor
// por uma linha das Configurações, só com o D-pad.
import { useEffect, useState } from 'react';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, cleanup, fireEvent, screen, act } from '@testing-library/react';
import { installFakeStorage } from '../testing/fakeStorage';
import { storage } from '../services/storage';
import { playlistService } from '../services/playlistService';
import { garantirDonoDosDados, recusarHeranca } from '../services/profileScope';
import { Settings } from './Settings';
import { FocusContext, type FocusZone } from '../contexts/FocusContext';

if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = () => undefined;
}

function entrar(c: { url: string; username: string; password: string }) {
    storage.saveCredentials(c);
    playlistService.registerFromLogin(c);
}
const tecla = (key: string) => fireEvent.keyDown(window, { key });
const assentar = () => act(async () => { await Promise.resolve(); });
const focado = () => document.querySelector('.settings-option.focused')?.textContent ?? '';

function irAoTrazer(): void {
    for (let i = 0; i < 40 && !document.querySelector('#sec-playlists .settings-option.focused'); i++) tecla('ArrowDown');
    for (let i = 0; i < 6 && !focado().includes('Trazer favoritos'); i++) tecla('ArrowRight');
}

beforeEach(() => {
    installFakeStorage();
    entrar({ url: 'http://a.tv', username: 'u', password: 'p' });
    garantirDonoDosDados();
    storage.addFavorite({ id: '120', type: 'channel', title: 'Globo' });
    entrar({ url: 'http://b.tv', username: 'u', password: 'p' });
    recusarHeranca(); // o "Não" que a pessoa se arrependeu de ter dado
});
afterEach(() => cleanup());

describe('Configurações: trazer dados de outro provedor', () => {
    it('a linha existe depois do Não, abre a pergunta e traz os favoritos', async () => {
        render(<Settings />);
        await assentar();
        irAoTrazer();
        expect(focado()).toContain('Trazer favoritos e progresso de outro provedor');
        tecla('Enter');
        await assentar();
        expect(screen.getByText('Trazer favoritos e progresso?')).toBeTruthy();

        tecla('ArrowLeft');
        tecla('Enter');
        await assentar();
        expect(screen.queryByText('Trazer favoritos e progresso?')).toBeNull();
        expect(storage.getFavorites().map(f => f.title)).toEqual(['Globo']);
        expect(screen.getByText(/Favoritos e progresso trazidos/)).toBeTruthy();
    });

    it('com a pergunta aberta a página de baixo não ouve a tecla (uma tecla, uma ação)', async () => {
        render(<Settings />);
        await assentar();
        irAoTrazer();
        tecla('Enter');
        await assentar();
        tecla('ArrowLeft'); // escolhe "Trazer tudo"; se a página também ouvisse, o foco dela sairia do botão
        expect(focado()).toContain('Trazer favoritos e progresso de outro provedor');
    });

    it('sem outro provedor com dado a linha não aparece', async () => {
        cleanup();
        installFakeStorage();
        entrar({ url: 'http://a.tv', username: 'u', password: 'p' });
        garantirDonoDosDados();
        entrar({ url: 'http://b.tv', username: 'u', password: 'p' });
        render(<Settings />);
        await assentar();
        expect(screen.queryByText(/Trazer favoritos e progresso de outro provedor/)).toBeNull();
    });
});

describe('Configurações: a pergunta e o que acontece por cima dela', () => {
    it('com um aviso de lembrete no ar (zona overlay) o OK não traz o dado por baixo', async () => {
        const ponte: { mudar: (z: FocusZone) => void } = { mudar: () => undefined };
        function Casca() {
            const [zona, setZona] = useState<FocusZone>('content');
            useEffect(() => { ponte.mudar = setZona; }, []);
            return (
                <FocusContext.Provider value={{ focusZone: zona, setFocusZone: setZona }}>
                    <Settings />
                </FocusContext.Provider>
            );
        }
        render(<Casca />);
        await assentar();
        irAoTrazer();
        tecla('Enter');
        await assentar();
        tecla('ArrowLeft'); // foco em "Trazer tudo"
        act(() => ponte.mudar('overlay')); // o aviso de lembrete sobe e fica dono das teclas
        tecla('Enter'); // o OK do "Assistir agora"
        await assentar();
        expect(storage.getFavorites()).toEqual([]);
        expect(screen.getByText('Trazer favoritos e progresso?')).toBeTruthy();
    });

    it('a origem some com a página aberta: o OK na linha não derruba o app, a linha sai', async () => {
        render(<Settings />);
        await assentar();
        irAoTrazer();
        localStorage.removeItem('neostream_favorites'); // o perfil que guardava o dado do A foi apagado
        tecla('Enter');
        await assentar();
        expect(screen.queryByText('Trazer favoritos e progresso?')).toBeNull();
        expect(screen.queryByText(/📥 Trazer favoritos/)).toBeNull();
        expect(screen.getByText(/Não há mais favoritos/)).toBeTruthy();
    });
});
