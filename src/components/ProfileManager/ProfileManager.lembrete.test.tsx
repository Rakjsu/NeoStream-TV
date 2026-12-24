// @vitest-environment jsdom
//
// Com um aviso de lembrete por cima, ele é o dono das teclas: o OK em "Assistir
// agora" não pode, ao mesmo tempo, fechar o aviso e trocar o perfil ativo (o
// progresso e os favoritos passariam a ir para o perfil de outra pessoa).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import { installFakeStorage } from '../../testing/fakeStorage';
import { profileService } from '../../services/profileService';
import { ProfileManager } from './ProfileManager';

const tecla = (key: string) => act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); });

beforeEach(() => {
    installFakeStorage();
    Element.prototype.scrollIntoView = function () { /* jsdom */ };
    localStorage.setItem('neostream_tv_profiles', JSON.stringify({
        profiles: [
            { id: 'a', name: 'Principal', avatar: 'a', createdAt: '' },
            { id: 'z', name: 'Zeca', avatar: 'z', createdAt: '' },
        ],
        activeProfileId: 'a',
    }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('Perfis com lembrete no ar', () => {
    it('sem aviso, OK no Zeca troca o perfil (a regra de sempre)', async () => {
        const trocou = vi.fn();
        render(<ProfileManager onClose={() => {}} onProfileSwitched={trocou} />);
        await act(async () => { await Promise.resolve(); });
        tecla('ArrowRight'); tecla('ArrowRight'); // Editar, depois o cartão do Zeca
        tecla('Enter');
        expect(profileService.getActiveProfile()?.id).toBe('z');
        expect(trocou).toHaveBeenCalled();
    });

    it('com o aviso por cima, OK não troca o perfil por trás dele', async () => {
        const trocou = vi.fn();
        render(<ProfileManager onClose={() => {}} onProfileSwitched={trocou} enabled={false} />);
        await act(async () => { await Promise.resolve(); });
        tecla('ArrowRight'); tecla('ArrowRight'); // Editar, depois o cartão do Zeca
        tecla('Enter');
        expect(profileService.getActiveProfile()?.id).toBe('a');
        expect(trocou).not.toHaveBeenCalled();
    });
});
