// @vitest-environment jsdom
//
// 🧒 Formulário de perfil: PIN em bolinhas e digitado duas vezes (item 59), perfil
// infantil na criação e Kids extra que dá pra excluir (item 60), avatares que são
// os que a tela oferece (T050), foco único no formulário (item 73) e títulos sem
// palavra repetida (item 78).
//
// Tela de verdade, serviços de verdade (localStorage do jsdom), teclas como a
// TV entrega.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, cleanup, fireEvent, screen, waitFor, act } from '@testing-library/react';
import { ProfileManager } from './ProfileManager';
import { profileService } from '../../services/profileService';
import { parentalService } from '../../services/parentalService';

// O CSS não carrega no jsdom: as regras de aparência são conferidas no texto
const css = readFileSync(resolve(process.cwd(), 'src/components/ProfileManager/ProfileManager.css'), 'utf8');

const ENTER = { key: 'Enter', keyCode: 13 };
const BAIXO = { key: 'ArrowDown', keyCode: 40 };
const DIREITA = { key: 'ArrowRight', keyCode: 39 };
const ESQUERDA = { key: 'ArrowLeft', keyCode: 37 };

function apertar(tecla: { key: string; keyCode: number }): void {
    fireEvent.keyDown(document.activeElement ?? document.body, tecla);
}

async function esvaziarEfeitos(): Promise<void> {
    await act(async () => { await Promise.resolve(); });
}

async function montar(): Promise<void> {
    render(<ProfileManager onClose={() => { /* não interessa aqui */ }} />);
    await screen.findByText('Principal');
    await esvaziarEfeitos();
}

function campoNome(): HTMLInputElement {
    return screen.getByPlaceholderText('Digite o nome...') as HTMLInputElement;
}
function campoPin(): HTMLInputElement {
    return (screen.queryByPlaceholderText('Sem PIN') ?? screen.getByPlaceholderText('••••')) as HTMLInputElement;
}
function campoPin2(): HTMLInputElement {
    return document.querySelectorAll<HTMLInputElement>('.pm-input')[2];
}
function botaoSalvar(): HTMLButtonElement {
    return screen.getByText('✓ Salvar') as HTMLButtonElement;
}

/** O formulário nasce com o teclado do Nome aberto: OK fecha, e aí o D-pad anda. */
function fecharTeclado(): void {
    if (document.activeElement instanceof HTMLInputElement) apertar(ENTER);
}

function abrirNovoPerfil(): void {
    fireEvent.click(screen.getByText('Adicionar Perfil'));
    expect(screen.getByText('Novo Perfil')).toBeTruthy();
    fecharTeclado();
}

function abrirEdicao(nome: string): void {
    fireEvent.click(card(nome));
    expect(screen.getByText('Editar Perfil')).toBeTruthy();
    fecharTeclado();
}

/** ↓ até os botões e → no Salvar. */
function ateOSalvar(): void {
    for (let i = 0; i < 8 && !screen.getByText('Cancelar').classList.contains('focused'); i++) apertar(BAIXO);
    apertar(DIREITA);
    expect(botaoSalvar().classList.contains('focused')).toBe(true);
}

function card(nome: string): HTMLElement {
    const el = Array.from(document.querySelectorAll<HTMLElement>('.pm-profile-card'))
        .find(c => c.querySelector('.pm-profile-name')?.firstChild?.textContent === nome);
    if (!el) throw new Error(`card "${nome}" não encontrado`);
    return el;
}

/** → até o foco do D-pad pousar no "Excluir" do cartão. */
function irAteExcluir(nome: string): void {
    const botao = card(nome).querySelector('.pm-btn-delete');
    for (let i = 0; i < 12 && !botao?.classList.contains('tv-focused'); i++) apertar(DIREITA);
    expect(botao?.classList.contains('tv-focused')).toBe(true);
}

describe('ProfileManager — formulário do perfil', () => {
    beforeEach(() => {
        localStorage.clear();
    });
    afterEach(() => {
        cleanup();
        localStorage.clear();
    });

    describe('PIN do perfil (item 59)', () => {
        it('os campos de PIN mostram bolinhas, não os números', () => {
            // O CSS não carrega no jsdom: confere a regra e a classe do campo
            expect(css).toMatch(/\.pm-input-secreto\s*\{[^}]*-webkit-text-security:\s*disc/);
        });

        it('o PIN só é gravado se for digitado duas vezes igual', async () => {
            await montar();
            abrirNovoPerfil();
            fireEvent.change(campoNome(), { target: { value: 'Joana' } });
            expect(campoPin().className).toContain('pm-input-secreto');
            // Sem PIN digitado, não há o que repetir
            expect(screen.queryByText('Repita o PIN')).toBeNull();
            fireEvent.change(campoPin(), { target: { value: '1234' } });
            expect(campoPin2().className).toContain('pm-input-secreto');

            // Um dedo errado na 2ª vez: nada é criado e o aviso aponta o campo
            fireEvent.change(campoPin2(), { target: { value: '1243' } });
            fireEvent.click(botaoSalvar());
            expect((await screen.findByRole('alert')).textContent).toBe('Os dois PINs precisam ser iguais.');
            expect(campoPin2().className).toContain('tv-focused');
            // Cheio com os 4 dígitos errados ele ignoraria o que viesse: limpa
            expect(campoPin2().value).toBe('');
            expect(profileService.getAllProfiles().map(p => p.name)).not.toContain('Joana');

            fireEvent.change(campoPin2(), { target: { value: '1234' } });
            expect(screen.queryByRole('alert')).toBeNull();
            fireEvent.click(botaoSalvar());
            await waitFor(() => {
                expect(profileService.getAllProfiles().map(p => p.name)).toContain('Joana');
            });
            const joana = profileService.getAllProfiles().find(p => p.name === 'Joana');
            expect(await profileService.verifyPin(joana!.id, '1234')).toBe(true);
        });

        it('o D-pad chega no "Repita o PIN" e volta dele', async () => {
            await montar();
            abrirNovoPerfil();
            fireEvent.change(campoPin(), { target: { value: '1234' } });

            apertar(BAIXO); // nome → PIN
            apertar(BAIXO); // PIN → Repita o PIN
            expect(campoPin2().className).toContain('tv-focused');
            apertar(ENTER);
            expect(document.activeElement).toBe(campoPin2());
        });
    });

    describe('perfil infantil (item 60)', () => {
        it('a criação tem a linha "Perfil infantil", que nasce em Não e liga pelo controle', async () => {
            await montar();
            abrirNovoPerfil();
            fireEvent.change(campoNome(), { target: { value: 'Ana' } });
            expect(screen.getByText('Perfil infantil')).toBeTruthy();

            apertar(BAIXO); // nome → PIN
            apertar(BAIXO); // PIN → Perfil infantil
            apertar(ENTER); // Não → Sim
            ateOSalvar();
            apertar(ENTER);

            await waitFor(() => {
                expect(profileService.getAllProfiles().map(p => p.name)).toContain('Ana');
            });
            expect(profileService.getAllProfiles().find(p => p.name === 'Ana')?.isKids).toBe(true);
        });

        it('sem mexer na linha o perfil continua adulto', async () => {
            await montar();
            abrirNovoPerfil();
            fireEvent.change(campoNome(), { target: { value: 'Beto' } });
            fireEvent.click(botaoSalvar());
            await waitFor(() => {
                expect(profileService.getAllProfiles().map(p => p.name)).toContain('Beto');
            });
            expect(profileService.getAllProfiles().find(p => p.name === 'Beto')?.isKids).toBeFalsy();
        });

        it('editar não oferece a linha (um adulto nunca vira Kids nem o contrário por aqui)', async () => {
            await montar();
            abrirEdicao('Principal');
            expect(screen.queryByText('Perfil infantil')).toBeNull();
        });

        it('um Kids extra tem Excluir; o único Kids não tem nem Editar nem Excluir', async () => {
            profileService.initialize();
            await profileService.createProfile({ name: 'Ana', avatar: '👤', isKids: true });
            await montar();

            expect(card('Kids').querySelector('.pm-btn-delete')).not.toBeNull();
            expect(card('Kids').querySelector('.pm-btn-edit')).toBeNull();
            expect(card('Ana').querySelector('.pm-btn-delete')).not.toBeNull();

            // Excluindo Ana, o Kids de fábrica fica sozinho e sem ações
            irAteExcluir('Ana');
            apertar(ENTER);
            expect(screen.getByText('Excluir Perfil?')).toBeTruthy();
            apertar(DIREITA); // Cancelar → Excluir
            apertar(ENTER);

            await waitFor(() => {
                expect(profileService.getAllProfiles().map(p => p.name)).not.toContain('Ana');
            });
            expect(card('Kids').querySelector('.pm-btn-delete')).toBeNull();
            expect(profileService.deleteProfile('kids-default')).toBe(false);
        });

        // A criança no Kids ativo não apaga o perfil do irmão: pede o parental
        it('do Kids, excluir outro Kids pede o PIN parental', async () => {
            profileService.initialize();
            await profileService.createProfile({ name: 'Ana', avatar: '👤', isKids: true });
            expect(await parentalService.set('9090')).toBe(true);
            profileService.setActiveProfile('kids-default');
            await montar();

            irAteExcluir('Ana');
            apertar(ENTER);
            await esvaziarEfeitos();

            expect(document.querySelector('.pin-overlay')).not.toBeNull();
            expect(screen.getByText(/Controle parental/)).toBeTruthy();
            expect(profileService.getAllProfiles().map(p => p.name)).toContain('Ana');
        });
    });

    describe('avatares (T050)', () => {
        it('o formulário oferece emoji e o 👤 do Principal aparece escolhido e com o foco', async () => {
            await montar();
            abrirEdicao('Principal');
            apertar(BAIXO);   // nome → PIN
            apertar(BAIXO);   // PIN → avatares

            const opcoes = Array.from(document.querySelectorAll('.pm-avatar-option')).map(b => b.textContent);
            expect(opcoes[0]).toBe('👤');
            expect(opcoes).not.toContain('A');
            const escolhido = document.querySelectorAll('.pm-avatar-option.selected');
            expect(escolhido).toHaveLength(1);
            expect(escolhido[0].textContent).toBe('👤');
            expect(document.querySelector('.pm-avatar-option.focused')?.textContent).toBe('👤');
        });

        it('quem já tinha uma letra continua com ela escolhida e focada, e o OK não troca por outro', async () => {
            profileService.initialize();
            expect(await profileService.updateProfile('default', { avatar: 'C' })).toBe(true);
            await montar();
            abrirEdicao('Principal');
            apertar(BAIXO);
            apertar(BAIXO); // avatares

            const escolhido = document.querySelectorAll('.pm-avatar-option.selected');
            expect(escolhido).toHaveLength(1);
            expect(escolhido[0].textContent).toBe('C');
            expect(document.querySelector('.pm-avatar-option.focused')?.textContent).toBe('C');

            apertar(ENTER);
            expect(document.querySelector('.pm-avatar-option.selected')?.textContent).toBe('C');
        });

        it('escolher outro avatar pelo controle grava o emoji', async () => {
            await montar();
            abrirEdicao('Principal');
            apertar(BAIXO);
            apertar(BAIXO); // avatares, no 👤
            apertar(DIREITA);
            apertar(ENTER);
            ateOSalvar();
            apertar(ENTER);

            await waitFor(() => {
                expect(profileService.getAllProfiles().find(p => p.id === 'default')?.avatar).toBe('😀');
            });
        });
    });

    describe('foco do formulário (item 73)', () => {
        it('com o foco no Nome nenhum avatar parece focado', async () => {
            await montar();
            abrirNovoPerfil();
            expect(campoNome().className).toContain('tv-focused');
            expect(document.querySelector('.pm-avatar-option.focused')).toBeNull();

            apertar(BAIXO);
            apertar(BAIXO);
            apertar(BAIXO); // nome → PIN → perfil infantil → avatares
            expect(document.querySelectorAll('.pm-avatar-option.focused')).toHaveLength(1);
            expect(document.querySelector('.tv-focused.pm-input')).toBeNull();
        });

        it('o ativo com foco ganha o anel da cor de destaque, não só o verde', () => {
            expect(css).toMatch(/\.pm-profile-card\.active\.focused\s*\{[^}]*border-color:\s*var\(--ns-accent\)/);
            expect(css).toMatch(/\.pm-avatar-option\.selected\.focused\s*\{[^}]*border-color:\s*var\(--ns-accent\)/);
        });
    });

    describe('títulos sem palavra repetida (item 78)', () => {
        it('a lista abre com "Gerenciar Perfis" e nada além', async () => {
            await montar();
            expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Gerenciar Perfis');
        });

        it('criar e editar mostram só o título', async () => {
            await montar();
            abrirNovoPerfil();
            expect(document.querySelector('.pm-modal-header')?.textContent).toBe('Novo Perfil');
            fireEvent.click(screen.getByText('Cancelar'));
            abrirEdicao('Principal');
            expect(document.querySelector('.pm-modal-header')?.textContent).toBe('Editar Perfil');
        });

        it('excluir mostra só "Excluir Perfil?"', async () => {
            profileService.initialize();
            await profileService.createProfile({ name: 'Beto', avatar: '👤' });
            await montar();
            irAteExcluir('Beto');
            apertar(ENTER);
            expect(document.querySelector('.pm-modal-header')?.textContent).toBe('Excluir Perfil?');
            apertar(ESQUERDA);
        });

        it('o nome do perfil fica centralizado no cartão', () => {
            expect(css).toMatch(/\.pm-profile-name\s*\{[^}]*text-align:\s*center/);
        });
    });
});
