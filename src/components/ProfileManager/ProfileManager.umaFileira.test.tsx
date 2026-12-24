// @vitest-environment jsdom
//
// A lista de Perfis navegava como se tivesse 3 colunas; a fileira leva 5 (T049).
//
// O `handleNavigate` fazia a conta de uma grade de 3 colunas (`const cols = 3`:
// ↓ soma 3, ↑ subtrai 3, só os índices 0-2 sobem pro X). O `.pm-profiles-grid`
// não era grade de 3: era flex com quebra, 200px de cartão + 24px de gap num
// contêiner de 1200px — cabem 5, e o teto é MAX_PROFILES = 5. A lista nunca
// tinha segunda fileira. Na TV:
//   - ↓ no 1º cartão levava o anel pro 4º, que está AO LADO na mesma fileira;
//   - ↑ no 4º/5º cartão devolvia pro 1º/2º em vez de subir pro X.
//
// A correção declara o mesmo número nas duas pontas: a folha diz "uma fileira"
// (flex-wrap: nowrap) e o D-pad anda como uma fileira. O teste monta o
// componente de verdade, com o profileService de verdade (localStorage do
// jsdom) e a folha de estilo de verdade, e confere as duas pontas.
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { render, cleanup, fireEvent, screen, act, waitFor } from '@testing-library/react';
import { ProfileManager } from './ProfileManager';
import { profileService, MAX_PROFILES } from '../../services/profileService';

const CIMA = { key: 'ArrowUp', keyCode: 38 };
const BAIXO = { key: 'ArrowDown', keyCode: 40 };
const DIREITA = { key: 'ArrowRight', keyCode: 39 };
const ESQUERDA = { key: 'ArrowLeft', keyCode: 37 };

// Sob jsdom o import.meta.url é http: o caminho parte do cwd (raiz do projeto).
const FOLHA = path.resolve('src/components/ProfileManager/ProfileManager.css');

let estilo: HTMLStyleElement | null = null;

function apertar(tecla: { key: string; keyCode: number }): void {
    fireEvent.keyDown(document.activeElement ?? document.body, tecla);
}

function botaoFechar(): HTMLButtonElement {
    return screen.getByRole('button', { name: 'Fechar' }) as HTMLButtonElement;
}

/** Tudo o que pode acender um anel na lista: cartões de perfil e o "+". */
function cartoes(): HTMLElement[] {
    return Array.from(document.querySelectorAll<HTMLElement>('.pm-profile-card, .pm-add-card'));
}

function indiceAceso(): number {
    return cartoes().findIndex(c => c.classList.contains('focused'));
}

/** O botão do sub-foco (Editar/Excluir) aceso na lista, se houver. */
function subFocoAceso(): Element | null {
    return document.querySelector('.pm-profiles-grid .tv-focused');
}

/**
 * Leva o anel até o cartão `alvo` só com →. Um cartão com Editar/Excluir
 * gasta mais de um → (o sub-foco anda dentro dele antes de sair), então a
 * conta de teclas depende do perfil: aperta até o anel CHEGAR, e falha alto
 * se não chegar num número de teclas que nenhuma fileira de 5 exige.
 */
function irPara(alvo: number): void {
    for (let i = 0; i < 20 && indiceAceso() !== alvo; i++) apertar(DIREITA);
    expect(indiceAceso(), `→ não chegou no cartão ${alvo}`).toBe(alvo);
}

/** Cria perfis extras (sem PIN) até a lista ter `total` perfis. */
async function completarAte(total: number): Promise<void> {
    profileService.initialize(); // Principal (ativo) + Kids
    const nomes = ['Ana', 'Bia', 'Caio'];
    while (profileService.getAllProfiles().length < total) {
        const nome = nomes[profileService.getAllProfiles().length - 2];
        expect(await profileService.createProfile({ name: nome, avatar: 'A' })).not.toBeNull();
    }
}

async function montar(totalDeCartoes: number): Promise<void> {
    render(<ProfileManager onClose={() => { /* não interessa aqui */ }} />);
    await screen.findByText('Principal');
    await waitFor(() => expect(cartoes()).toHaveLength(totalDeCartoes));
    // A lista chega num microtask fora do act: esvazia os efeitos pendentes
    // para o ouvinte de teclas já enxergar o perfil ativo.
    await act(async () => { await Promise.resolve(); });
    expect(indiceAceso()).toBe(0);
}

beforeAll(() => {
    estilo = document.createElement('style');
    estilo.textContent = readFileSync(FOLHA, 'utf-8');
    document.head.appendChild(estilo);
    if ((estilo.sheet?.cssRules.length ?? 0) === 0) {
        throw new Error('o jsdom não leu ProfileManager.css — o teste estaria medindo sem ela');
    }
});

afterAll(() => {
    estilo?.remove();
    estilo = null;
});

beforeEach(() => {
    localStorage.clear();
});

afterEach(() => {
    cleanup();
    localStorage.clear();
});

describe('ProfileManager — a lista de perfis é UMA fileira (T049)', () => {
    it('a folha não quebra a lista e o teto de perfis cabe numa fileira só', async () => {
        await completarAte(MAX_PROFILES);
        await montar(MAX_PROFILES);

        const grade = document.querySelector<HTMLElement>('.pm-profiles-grid');
        expect(grade).not.toBeNull();
        const g = getComputedStyle(grade as HTMLElement);
        // `wrap` era o que deixava a folha e o handleNavigate discordarem:
        // a folha decidia as fileiras pela largura, o código por um 3 fixo
        expect(g.flexWrap).toBe('nowrap');

        // Sem quebra, a fileira cheia tem de caber no contêiner. Conta com o
        // gap em TODOS os cartões: é o que o fallback do Chromium 69 faz
        // (margin-right em cada filho, em src/flex-gap-fallback.css)
        const gap = parseFloat(g.gap);
        const teto = parseFloat(g.maxWidth);
        expect(gap).toBeGreaterThan(0);
        expect(teto).toBeGreaterThan(0);
        for (const c of cartoes()) {
            const largura = parseFloat(getComputedStyle(c).width);
            expect(largura, c.className).toBeGreaterThan(0);
            expect(MAX_PROFILES * (largura + gap), c.className).toBeLessThanOrEqual(teto);
        }
    });

    it('↓ no 1º cartão não anda de lado (não há fileira de baixo)', async () => {
        await completarAte(3); // Principal, Kids, Ana + "Adicionar" = 4 cartões
        await montar(4);

        apertar(BAIXO);

        // Antes: o anel pulava pro 4º cartão ("Adicionar"), ao lado na fileira
        expect(indiceAceso()).toBe(0);
        expect(botaoFechar().classList.contains('focused')).toBe(false);
    });

    it('↑ do 4º cartão sobe pro X (não volta pro 1º)', async () => {
        await completarAte(3);
        await montar(4);
        const x = botaoFechar();

        irPara(3);
        apertar(CIMA);

        await waitFor(() => expect(x.classList.contains('focused')).toBe(true));
        // Com o X aceso nenhum cartão fica com anel
        expect(indiceAceso()).toBe(-1);
    });

    it('↑ do 5º cartão (lista cheia) sobe pro X (não volta pro 2º)', async () => {
        await completarAte(MAX_PROFILES);
        await montar(MAX_PROFILES);
        const x = botaoFechar();

        irPara(MAX_PROFILES - 1);
        apertar(CIMA);

        await waitFor(() => expect(x.classList.contains('focused')).toBe(true));
        expect(indiceAceso()).toBe(-1);
    });

    it('↓ do X devolve o anel ao cartão de onde se subiu', async () => {
        await completarAte(MAX_PROFILES);
        await montar(MAX_PROFILES);
        const x = botaoFechar();

        irPara(3);
        apertar(CIMA);
        await waitFor(() => expect(x.classList.contains('focused')).toBe(true));
        apertar(BAIXO);

        await waitFor(() => expect(x.classList.contains('focused')).toBe(false));
        expect(indiceAceso()).toBe(3);
    });

    it('↓ em qualquer cartão da fileira fica parado', async () => {
        await completarAte(MAX_PROFILES);
        await montar(MAX_PROFILES);

        for (let alvo = 0; alvo < MAX_PROFILES; alvo++) {
            irPara(alvo);
            apertar(BAIXO);
            expect(indiceAceso(), `↓ no cartão ${alvo}`).toBe(alvo);
            expect(botaoFechar().classList.contains('focused'), `↓ no cartão ${alvo}`).toBe(false);
        }
        // E ← continua andando pela fileira depois disso: do último pro vizinho
        apertar(ESQUERDA);
        expect(indiceAceso()).toBe(MAX_PROFILES - 2);
    });

    it('↓ com o Editar aceso não mexe em nada; ↑ sai pro X e a volta cai no cartão', async () => {
        await completarAte(3);
        await montar(4);
        const x = botaoFechar();

        // Principal (ativo, não-Kids): o 1º → acende o Editar dentro dele
        apertar(DIREITA);
        expect(subFocoAceso()?.textContent).toBe('Editar');

        // ↓ não tem pra onde ir: nem o sub-foco volta pro cartão
        apertar(BAIXO);
        expect(indiceAceso()).toBe(0);
        expect(subFocoAceso()?.textContent).toBe('Editar');

        // ↑ sai do cartão: o sub-foco zera, e voltar do X não cai no Editar
        apertar(CIMA);
        await waitFor(() => expect(x.classList.contains('focused')).toBe(true));
        apertar(BAIXO);
        await waitFor(() => expect(x.classList.contains('focused')).toBe(false));
        expect(indiceAceso()).toBe(0);
        expect(subFocoAceso()).toBeNull();
    });
});
