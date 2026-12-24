// @vitest-environment jsdom
//
// Provedor que mudou de endereço: a pergunta "trazer favoritos e progresso?"
// se responde só com o controle remoto (← → OK), e o padrão é NÃO copiar.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent, act } from '@testing-library/react';
import { HerancaDeProvedor } from './HerancaDeProvedor';
import { playlistService } from '../services/playlistService';
import { storage } from '../services/storage';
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
afterEach(cleanup);

describe('HerancaDeProvedor', () => {
    it('OK direto não copia nada (o foco nasce em "Não trazer") e não pergunta de novo', async () => {
        dois();
        const onDone = vi.fn();
        render(<HerancaDeProvedor onDone={onDone} />);
        await tecla(13);
        expect(onDone).toHaveBeenCalledWith(false);
        expect(storage.getFavorites()).toEqual([]);
        expect(devoOferecerHeranca()).toBe(false);
    });

    it('← e OK traz os favoritos do outro provedor', async () => {
        dois();
        const onDone = vi.fn();
        const { getByText } = render(<HerancaDeProvedor onDone={onDone} />);
        expect(getByText(/de a\.tv/)).not.toBeNull(); // diz de onde vem
        await tecla(37);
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
    });
});
