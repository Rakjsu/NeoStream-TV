// @vitest-environment jsdom
//
// O gerenciador de perfis fala o idioma da pessoa: título, cartões, o aviso do
// Salvar (que não é da primeira pintura) e o teclado de PIN saem em inglês e em
// alemão, e trocam com a tela aberta, sem remontar.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, cleanup, fireEvent, screen, act } from '@testing-library/react';
import '../../testing/idiomasCarregados';
import { ProfileManager } from './ProfileManager';
import { profileService } from '../../services/profileService';

const idioma = (language: string) => {
    localStorage.setItem('neostream_settings', JSON.stringify({ language }));
};
const trocarIdioma = (language: string) => act(() => {
    idioma(language);
    window.dispatchEvent(new Event('neostream-lang-change'));
});
const esvaziarEfeitos = () => act(async () => { await Promise.resolve(); });

async function abrir() {
    render(<ProfileManager onClose={() => { /* não interessa aqui */ }} />);
    await screen.findByText('Ana');
    await esvaziarEfeitos();
}

beforeEach(async () => {
    localStorage.clear();
    // Um perfil com PIN: o selo "PIN ativo" e o teclado de PIN aparecem
    profileService.getAllProfiles();
    await profileService.createProfile({ name: 'Ana', avatar: '🐱', pin: '1234' });
    await profileService.createProfile({ name: 'Bia', avatar: '🐶', pin: '1234' });
});

afterEach(() => {
    cleanup();
    localStorage.clear();
});

describe('ProfileManager em outros idiomas', () => {
    it('inglês: título, selos e botões da lista', async () => {
        idioma('en');
        await abrir();
        expect(screen.getByText('Manage Profiles')).toBeTruthy();
        expect(screen.getByText('Add Profile')).toBeTruthy();
        expect(screen.getByText('Active')).toBeTruthy();
        expect(screen.getAllByText('PIN active')).toHaveLength(2);
        expect(screen.getByLabelText('Close')).toBeTruthy();
    });

    it('alemão: o aviso do Salvar sem nome e o teclado de PIN', async () => {
        idioma('de');
        await abrir();
        expect(screen.getByText('Profile verwalten')).toBeTruthy();
        expect(screen.getAllByText('PIN aktiv')).toHaveLength(2);

        fireEvent.click(screen.getByText('Profil hinzufügen'));
        expect(screen.getByText('Neues Profil')).toBeTruthy();
        expect(screen.getByText('PIN (4 Ziffern) — optional')).toBeTruthy();
        fireEvent.click(screen.getByText('✓ Speichern'));
        expect(screen.getByRole('alert').textContent).toBe('Geben Sie dem Profil einen Namen.');
    });

    it('troca o idioma com a tela aberta: o aviso e a lista trocam juntos', async () => {
        idioma('en');
        await abrir();
        fireEvent.click(screen.getByText('Add Profile'));
        fireEvent.click(screen.getByText('✓ Save'));
        expect(screen.getByRole('alert').textContent).toBe('Give the profile a name.');

        trocarIdioma('de');
        expect(screen.getByRole('alert').textContent).toBe('Geben Sie dem Profil einen Namen.');
        expect(screen.getByText('Neues Profil')).toBeTruthy();

        trocarIdioma('pt');
        expect(screen.getByRole('alert').textContent).toBe('Dê um nome ao perfil.');
        expect(screen.getByText('Novo Perfil')).toBeTruthy();
    });

    it('o teclado de PIN do perfil: título e rodapé trocam de idioma', async () => {
        idioma('en');
        await abrir();
        // Entrar no perfil com PIN abre o teclado de PIN
        // O perfil ativo abre a edição: o outro é que pede o PIN
        const outro = profileService.getActiveProfile()?.name === 'Ana' ? 'Bia' : 'Ana';
        fireEvent.click(screen.getByText(outro));
        expect(await screen.findByText('🔒 Enter the PIN')).toBeTruthy();
        expect(screen.getByText('Remote number keys also work · Back cancels')).toBeTruthy();
        await trocarIdioma('de');
        expect(screen.getByText('🔒 PIN eingeben')).toBeTruthy();
        expect(screen.getByText('Zahlentasten der Fernbedienung gehen auch · Zurück bricht ab')).toBeTruthy();
    });
});
