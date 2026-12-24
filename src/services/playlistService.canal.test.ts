// Último canal e zap valem só no provedor em que foram vistos (os ids se repetem
// entre provedores) e vivem POR PROVEDOR, em cada perfil: trocar de provedor não
// apaga nada, o novo não enxerga o canal do antigo (o "Ligar e assistir" não
// toca canal errado) e voltar ao antigo reencontra o canal dele.
import { describe, it, expect, beforeEach } from 'vitest';
import { installFakeStorage, setPerfilAtivo } from '../testing/fakeStorage';
import { playlistService } from './playlistService';
import { storage } from './storage';
import { garantirDonoDosDados } from './profileScope';
import { zapHistory } from './liveExtras';

const A = { url: 'http://a.invalid', username: 'u', password: 'p' };
const B = { url: 'http://novo.invalid', username: 'n', password: 'p' };

function entrar(c: { url: string; username: string; password: string }) {
    storage.saveCredentials(c);
    playlistService.registerFromLogin(c);
}

describe('canal e zap por provedor, em cada perfil', () => {
    beforeEach(() => {
        installFakeStorage();
        setPerfilAtivo('ana');
    });

    it('login em provedor novo: nenhum canal do antigo; voltar ao antigo reencontra o dele', () => {
        entrar(A);
        garantirDonoDosDados();
        storage.setLastChannel(123);
        zapHistory.push(123);

        entrar(B);
        expect(storage.getLastChannel()).toBeNull();
        expect(zapHistory.get()).toEqual([]);

        const idA = playlistService.list().find(p => p.url.includes('a.invalid'))!.id;
        expect(playlistService.setActive(idA)).toBe(true);
        expect(storage.getLastChannel()).toBe(123);
        expect(zapHistory.get()).toEqual([123]);
    });

    it('registrar de novo o mesmo provedor guarda o canal', () => {
        entrar(A);
        garantirDonoDosDados();
        storage.setLastChannel(123);
        entrar({ ...A, password: 'novo' });
        expect(storage.getLastChannel()).toBe(123);
    });

    it('setActive para outro provedor não apaga o canal do anterior', () => {
        entrar(A);
        garantirDonoDosDados();
        storage.setLastChannel(123);
        entrar(B);
        storage.setLastChannel(9);
        const idA = playlistService.list().find(p => p.url.includes('a.invalid'))!.id;
        playlistService.setActive(idA);
        expect(storage.getLastChannel()).toBe(123);
        const idB = playlistService.list().find(p => p.url.includes('novo.invalid'))!.id;
        playlistService.setActive(idB);
        expect(storage.getLastChannel()).toBe(9);
    });
});
