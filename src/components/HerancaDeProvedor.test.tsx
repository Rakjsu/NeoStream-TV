// @vitest-environment jsdom
//
// Provedor que mudou de endereço: a pergunta "trazer favoritos e progresso?"
// se responde só com o controle remoto (← → OK), e o padrão é NÃO copiar.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent, act } from '@testing-library/react';
import { HerancaDeProvedor } from './HerancaDeProvedor';
import { playlistService } from '../services/playlistService';
import { storage } from '../services/storage';
import { progressService } from '../services/progressService';
import { garantirDonoDosDados, devoOferecerHeranca } from '../services/profileScope';

const tecla = (keyCode: number) => act(async () => { fireEvent.keyDown(window, { key: 'Unidentified', keyCode }); });

function dois() {
    const A = { url: 'http://a.tv', username: 'u', password: 'p' };
    storage.saveCredentials(A);
    playlistService.registerFromLogin(A);
    garantirDonoDosDados();
    storage.addFavorite({ id: '120', type: 'channel', title: 'Globo' });
    const B = { url: 'http://b.tv', username: 'u', password: 'p' };
    storage.saveCredentials(B);
    playlistService.registerFromLogin(B);
}

beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

/** Monta a pergunta com o relógio da tela nas mãos do teste: `passaram(ms)` é o tempo que ela está aberta */
function montar(onDone: () => void) {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    return render(<HerancaDeProvedor onDone={onDone} />);
}
const passaram = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

describe('HerancaDeProvedor', () => {
    it('OK direto não copia nada (o foco nasce em "Não trazer") e não pergunta de novo', async () => {
        dois();
        const onDone = vi.fn();
        montar(onDone);
        passaram(1100);
        await tecla(13);
        expect(onDone).toHaveBeenCalledWith(false);
        expect(storage.getFavorites()).toEqual([]);
        expect(devoOferecerHeranca()).toBe(false);
    });

    it('o OK de quem apertou de novo logo depois do login não vira um "Não" para sempre', async () => {
        dois();
        const onDone = vi.fn();
        montar(onDone);
        await tecla(13);
        expect(onDone).not.toHaveBeenCalled();
        expect(devoOferecerHeranca()).toBe(true);
        passaram(1100);
        await tecla(13);
        expect(onDone).toHaveBeenCalledWith(false);
    });

    it('com dois provedores com dado, cada um tem o seu botão e traz só o que é dele', async () => {
        const U = { url: 'http://a.tv', username: 'ua', password: 'p' };
        storage.saveCredentials(U);
        playlistService.registerFromLogin(U);
        garantirDonoDosDados();
        storage.addFavorite({ id: '1', type: 'channel', title: 'do A' });
        const V = { url: 'http://b.tv', username: 'ub', password: 'p' };
        storage.saveCredentials(V);
        playlistService.registerFromLogin(V);
        storage.addFavorite({ id: '2', type: 'channel', title: 'do B' });
        const N = { url: 'http://c.tv', username: 'uc', password: 'p' };
        storage.saveCredentials(N);
        playlistService.registerFromLogin(N);

        const onDone = vi.fn();
        const { getByText } = render(<HerancaDeProvedor onDone={onDone} />);
        expect(getByText('Trazer de b.tv')).not.toBeNull();
        expect(getByText('Trazer de a.tv')).not.toBeNull();
        await tecla(37); // de "Não trazer" para o do A (o do B vem primeiro)
        expect(getByText('Trazer de a.tv').className).toContain('tv-focused');
        await tecla(13);
        expect(onDone).toHaveBeenCalledWith(true);
        expect(storage.getFavorites().map(f => f.title)).toEqual(['do A']);
    });

    it('← e OK traz os favoritos do outro provedor', async () => {
        dois();
        const onDone = vi.fn();
        const { getByText } = render(<HerancaDeProvedor onDone={onDone} />);
        expect(getByText(/de a\.tv/)).not.toBeNull(); // diz de onde vem
        await tecla(37); // de "Não trazer" para o do A (o do B vem primeiro)
        expect(getByText('Trazer tudo').className).toContain('tv-focused');
        await tecla(13);
        expect(onDone).toHaveBeenCalledWith(true);
        expect(storage.getFavorites().map(f => f.title)).toEqual(['Globo']);
    });

    it('Voltar decide depois: nada copiado e a pergunta continua pendente', async () => {
        dois();
        const onDone = vi.fn();
        render(<HerancaDeProvedor onDone={onDone} />);
        await tecla(10009);
        expect(onDone).toHaveBeenCalled();
        expect(devoOferecerHeranca()).toBe(true);
        // e segue pendente mesmo depois de a pessoa assistir algo no provedor novo
        progressService.saveMovie({ id: '900', name: 'Outro', time: 60, duration: 7200 });
        expect(devoOferecerHeranca()).toBe(true);
    });
});
