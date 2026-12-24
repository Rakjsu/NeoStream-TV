// @vitest-environment jsdom
//
// #93 (resto) — o "lembrar depois" (🔴, 24h) valia por validade. Conta
// bloqueada ou vencida sem data tem validade null: adiar o aviso de uma lista
// escondia o da outra, e adiar "vence em 5 dias" escondia a faixa de "bloqueada"
// que o provedor pôs depois, com a mesma validade.
import { describe, it, expect, beforeEach } from 'vitest';
import { installFakeStorage } from '../testing/fakeStorage';
import { accountService } from './accountService';
import type { AuthResponse } from '../types';

function guardar(usuario: string, status: string, expDate: string | null, url = 'http://a.invalid'): void {
    accountService.save({
        user_info: { username: usuario, status, exp_date: expDate, is_trial: '0', active_cons: '0', max_connections: '1', created_at: '1' },
        server_info: { url, timezone: 'UTC' },
    } as unknown as AuthResponse);
}
const em5Dias = () => String(Math.floor(Date.now() / 1000) + 5 * 86400);

beforeEach(() => { installFakeStorage(); });

describe('accountService: o adiamento do aviso vale só para a conta e a situação adiadas', () => {
    it('adiar a lista A bloqueada sem data não esconde o aviso da lista B vencida sem data', () => {
        guardar('a', 'Banned', null);
        expect(accountService.shouldWarnExpiry()).toBe(true);
        accountService.snoozeExpiry();
        expect(accountService.shouldWarnExpiry()).toBe(false);

        guardar('b', 'Expired', null, 'http://b.invalid');
        expect(accountService.shouldWarnExpiry()).toBe(true);
    });

    it('duas listas bloqueadas sem data: adiar o aviso de uma não esconde o da outra', () => {
        guardar('a', 'Banned', null);
        accountService.snoozeExpiry();
        guardar('b', 'Banned', null, 'http://b.invalid');
        expect(accountService.shouldWarnExpiry()).toBe(true);
    });

    it('adiar "vence em 5 dias" não esconde a faixa de bloqueada com a mesma validade', () => {
        const validade = em5Dias();
        guardar('a', 'Active', validade);
        accountService.snoozeExpiry();
        expect(accountService.shouldWarnExpiry()).toBe(false);

        guardar('a', 'Banned', validade);
        expect(accountService.shouldWarnExpiry()).toBe(true);
    });

    it('adiamento gravado por versão antiga (só a validade) segue valendo para "vencendo"', () => {
        const validade = em5Dias();
        guardar('a', 'Active', validade);
        localStorage.setItem('neostream_expiry_snooze', JSON.stringify({
            until: Date.now() + 3600_000, forExpiresAt: accountService.get()?.expiresAt,
        }));
        expect(accountService.shouldWarnExpiry()).toBe(false);
    });
});
