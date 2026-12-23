// @vitest-environment jsdom
//
// Item 48: uma das três listas da Home estourando o prazo derrubava as três
// fileiras. Só falhar as três mostra a tela de erro.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, waitFor } from '@testing-library/react';
import { installFakeStorage } from '../testing/fakeStorage';
import { api } from '../services/api';
import { Home } from './Home';

const texto = (seletor: string) => document.querySelector(seletor)?.textContent?.trim() ?? null;
const montar = () => render(<Home onNavigate={() => {}} onRequestExit={() => {}} onCancelExit={() => {}} />);

beforeEach(() => {
    installFakeStorage();
    Element.prototype.scrollIntoView = function () { /* jsdom */ };
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(api, 'getLiveStreams').mockResolvedValue([]);
    vi.spyOn(api, 'getVODStreams').mockResolvedValue([]);
    vi.spyOn(api, 'getSeries').mockResolvedValue([]);
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

describe('Home com lista que falha', () => {
    it('séries estourando o prazo não tira canais e filmes', async () => {
        vi.spyOn(api, 'getSeries').mockRejectedValue(new Error('Tempo esgotado.'));
        montar();
        await waitFor(() => expect(texto('.stat-card-live .stat-value')).toBe('0'));
        expect(document.querySelector('.home-load-error-text')).toBeNull();
    });

    it('as três falhando mostra o erro', async () => {
        vi.spyOn(api, 'getLiveStreams').mockRejectedValue(new Error('Tempo esgotado.'));
        vi.spyOn(api, 'getVODStreams').mockRejectedValue(new Error('Tempo esgotado.'));
        vi.spyOn(api, 'getSeries').mockRejectedValue(new Error('Tempo esgotado.'));
        montar();
        await waitFor(() => expect(texto('.home-load-error-text')).toContain('Tempo esgotado.'));
    });
});
