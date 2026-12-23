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
    it('séries estourando o prazo não tira canais e filmes, mas avisa', async () => {
        vi.spyOn(api, 'getSeries').mockRejectedValue(new Error('Tempo esgotado.'));
        montar();
        await waitFor(() => expect(texto('.stat-card-live .stat-value')).toBe('0'));
        // As fileiras ficam, mas o aviso avisa que uma lista não veio
        expect(texto('.home-load-error-text')).toContain('Tempo esgotado.');
    });

    it('uma lista falhando mantém as outras fileiras E mostra o aviso', async () => {
        vi.spyOn(api, 'getLiveStreams').mockRejectedValue(new TypeError('Failed to fetch'));
        vi.spyOn(api, 'getVODStreams').mockResolvedValue([
            { stream_id: 1, name: 'Filme A', category_id: '1', added: '1' } as never,
        ]);
        montar();
        await waitFor(() => expect(texto('.stat-card-vod .stat-value')).toBe('1'));
        expect(texto('.home-load-error-text')).toContain('Failed to fetch');
    });

    it('provedor só de canais com a lista de canais falhando não fica 0/0/0 calado', async () => {
        vi.spyOn(api, 'getLiveStreams').mockRejectedValue(new TypeError('Failed to fetch'));
        montar();
        await waitFor(() => expect(texto('.home-load-error-text')).toContain('Failed to fetch'));
    });

    it('as três falhando mostra o erro', async () => {
        vi.spyOn(api, 'getLiveStreams').mockRejectedValue(new Error('Tempo esgotado.'));
        vi.spyOn(api, 'getVODStreams').mockRejectedValue(new Error('Tempo esgotado.'));
        vi.spyOn(api, 'getSeries').mockRejectedValue(new Error('Tempo esgotado.'));
        montar();
        await waitFor(() => expect(texto('.home-load-error-text')).toContain('Tempo esgotado.'));
    });
});
