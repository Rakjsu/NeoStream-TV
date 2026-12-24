// @vitest-environment jsdom
//
// #93 (resto) — conta 'Banned'/'Disabled' (ou 'Expired' sem data) abria a
// Home sem faixa nenhuma: o aviso só olhava a data de validade.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, waitFor } from '@testing-library/react';
import { installFakeStorage } from '../testing/fakeStorage';
import { api } from '../services/api';
import { accountService } from '../services/accountService';
import type { AuthResponse } from '../types';
import { Home } from './Home';

function guardarConta(status: string, expDate: string | null): void {
    accountService.save({
        user_info: { username: 'u', status, exp_date: expDate, is_trial: '0', active_cons: '0', max_connections: '1', created_at: '1' },
        server_info: { url: 'x', timezone: 'UTC' },
    } as unknown as AuthResponse);
}

async function montarHome(): Promise<void> {
    render(<Home onNavigate={() => {}} onRequestExit={() => {}} onCancelExit={() => {}} />);
    await waitFor(() => {
        expect(document.querySelector('.stat-card-live .stat-value')?.textContent).toBe('0');
    });
}

beforeEach(() => {
    installFakeStorage();
    Element.prototype.scrollIntoView = function () { /* jsdom */ };
    vi.spyOn(api, 'getLiveStreams').mockResolvedValue([]);
    vi.spyOn(api, 'getVODStreams').mockResolvedValue([]);
    vi.spyOn(api, 'getSeries').mockResolvedValue([]);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const faixa = () => document.querySelector('.home-expiry-text')?.textContent ?? null;

describe('Home — faixa para conta bloqueada ou vencida só pelo status', () => {
    it.each(['Banned', 'Disabled'])('%s sem data de validade avisa que está bloqueada', async status => {
        guardarConta(status, null);
        await montarHome();
        expect(faixa()).toContain('bloqueada');
        expect(document.querySelector('.home-expiry.expired')).not.toBeNull();
    });

    it('Banned com validade ainda no futuro não diz "vence em N dias"', async () => {
        guardarConta('Banned', String(Math.floor(Date.now() / 1000) + 30 * 86400));
        await montarHome();
        expect(faixa()).toContain('bloqueada');
    });

    it('Expired sem data diz que a lista venceu', async () => {
        guardarConta('Expired', null);
        await montarHome();
        expect(faixa()).toContain('venceu');
    });

    it('conta Active e sem data não mostra faixa', async () => {
        guardarConta('Active', null);
        await montarHome();
        expect(faixa()).toBeNull();
    });
});
