// Como está a conta: o painel pode aceitar o login com a lista vencida ou bloqueada
// e só dizer no `status`. A mensagem do player depende disto (item 93).
import { describe, it, expect } from 'vitest';
import { accountService, EXPIRY_WARN_DAYS } from './accountService';

const DIA = 86400000;
const conta = (status: string, expiresAt?: number) => ({ status, expiresAt } as Parameters<typeof accountService.situacao>[0]);

describe('accountService.situacao', () => {
    it('sem conta salva, não acusa nada', () => {
        expect(accountService.situacao(null)).toBe('ok');
    });

    it.each(['Banned', 'banned ', 'Disabled'])('status %j é bloqueada, mesmo com data no futuro', (status) => {
        expect(accountService.situacao(conta(status, Date.now() + 90 * DIA))).toBe('bloqueada');
    });

    it('status Expired, ou data no passado com status Active, é vencida', () => {
        expect(accountService.situacao(conta('Expired', Date.now() + 90 * DIA))).toBe('vencida');
        expect(accountService.situacao(conta('Active', Date.now() - DIA))).toBe('vencida');
    });

    it('faltando EXPIRY_WARN_DAYS ou menos está vencendo; mais que isso, ok; sem data, ok', () => {
        expect(accountService.situacao(conta('Active', Date.now() + (EXPIRY_WARN_DAYS - 1) * DIA + 3600_000))).toBe('vencendo');
        expect(accountService.situacao(conta('Active', Date.now() + 90 * DIA))).toBe('ok');
        expect(accountService.situacao(conta('Active'))).toBe('ok');
    });
});
