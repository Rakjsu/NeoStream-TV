// @vitest-environment jsdom
//
// Em Perfis, com o foco em Editar/Excluir o cartão inteiro e o botão ficavam com
// o mesmo anel de 4px: o OK vale para o botão, e o cartão chamava mais atenção.
// O cartão ganha `sub-foco` nesse estado e o CSS tira o anel dele.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { render, cleanup, fireEvent, screen, act, waitFor } from '@testing-library/react';
import { ProfileManager } from './ProfileManager';
import { profileService } from '../../services/profileService';

beforeEach(() => { localStorage.clear(); profileService.initialize(); });
afterEach(() => { cleanup(); localStorage.clear(); });

describe('ProfileManager: um só anel no cartão', () => {
    it('o cartão focado só marca sub-foco quando o foco está em Editar/Excluir', async () => {
        render(<ProfileManager onClose={() => { /* não interessa */ }} />);
        await screen.findByText('Principal');
        await act(async () => { await Promise.resolve(); });
        const cartao = () => document.querySelector('.pm-profile-card.focused') as HTMLElement;
        await waitFor(() => expect(cartao()).not.toBeNull());
        expect(cartao().classList.contains('sub-foco')).toBe(false);
        expect(document.querySelector('.pm-profiles-grid .tv-focused')).toBeNull();

        fireEvent.keyDown(document.body, { key: 'ArrowRight', keyCode: 39 });
        await waitFor(() => expect(document.querySelector('.pm-profiles-grid .pm-btn.tv-focused')).not.toBeNull());
        expect(cartao().classList.contains('sub-foco')).toBe(true);
    });

    it('o CSS tira o anel do cartão em sub-foco, também no alto contraste', () => {
        const css = readFileSync(path.resolve('src/components/ProfileManager/ProfileManager.css'), 'utf8');
        expect(css).toMatch(/\.pm-profile-card\.focused\.sub-foco\s*\{[^}]*box-shadow:\s*0 20px 40px/);
        expect(css).toMatch(/\.pm-profile-card\.active\.focused\.sub-foco\s*\{/);
        const tema = readFileSync(path.resolve('src/theme.css'), 'utf8');
        expect(tema).toMatch(/\.pm-profile-card\.sub-foco\s*\{[^}]*outline:\s*none !important/);
    });
});
