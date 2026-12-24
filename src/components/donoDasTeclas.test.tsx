// @vitest-environment jsdom
//
// Uma tecla, uma ação: quando o aviso de lembrete sobe com o gerenciador de perfis,
// a busca ou o assistente abertos, o aviso é o único dono das teclas. Estes três
// recebem `enabled` (o App passa `!activeReminder`), como a pergunta de trazer dados.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent, act } from '@testing-library/react';
import { webcrypto } from 'node:crypto';
import { SetupWizard } from './SetupWizard';
import { GlobalSearch } from './GlobalSearch';
import { ProfileManager } from './ProfileManager';
import { profileService } from '../services/profileService';

if (!globalThis.crypto?.subtle) {
    Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
}

vi.mock('../services/searchCatalog', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../services/searchCatalog')>()),
    loadSearchCatalog: () => Promise.resolve({ live: [], movies: [], series: [] }),
}));

const voltar = () => act(async () => { fireEvent.keyDown(window, { key: 'XF86Back', keyCode: 10009 }); });

beforeEach(() => {
    localStorage.clear();
    profileService.initialize();
    if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = function () { /* jsdom */ };
});
afterEach(() => { cleanup(); });

describe('Voltar com o aviso de lembrete no ar', () => {
    it('assistente: sem `enabled` o Voltar do primeiro passo o fecha; com o aviso, não', async () => {
        const onFinish = vi.fn();
        const { rerender } = render(<SetupWizard onFinish={onFinish} enabled={false} />);
        await voltar();
        expect(onFinish).not.toHaveBeenCalled();
        rerender(<SetupWizard onFinish={onFinish} enabled />);
        await voltar();
        expect(onFinish).toHaveBeenCalledTimes(1);
    });

    it('gerenciador de perfis: o Voltar do aviso não fecha o gerenciador', async () => {
        const onClose = vi.fn();
        const { rerender } = render(<ProfileManager onClose={onClose} enabled={false} />);
        await voltar();
        expect(onClose).not.toHaveBeenCalled();
        rerender(<ProfileManager onClose={onClose} enabled />);
        await voltar();
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('busca: o Voltar do aviso não fecha a busca', async () => {
        const onClose = vi.fn();
        const { rerender } = render(<GlobalSearch onClose={onClose} enabled={false} />);
        await voltar();
        expect(onClose).not.toHaveBeenCalled();
        rerender(<GlobalSearch onClose={onClose} enabled />);
        await voltar();
        expect(onClose).toHaveBeenCalledTimes(1);
    });
});
