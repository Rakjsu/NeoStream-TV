// O contrato do profileService que ainda não tinha teste (T052).
//
// Parte das regras do modo Kids já está trancada em outros arquivos:
//  - verifyPin fail-CLOSED pra perfil sem PIN → profilePinLock.test.ts
//  - sair do Kids passa pelo gate parental    → ProfileManager.perfilAlheio.test.tsx
//  - purgeProfileData / scopedKey              → armazenamento.test.ts
//  - kidsFilter                                → catalogoLegado.test.ts
// Faltavam as que só moravam em comentário: o PIN do perfil gravado como hash,
// o deleteProfile que recusa o ativo e o Kids e que leva junto o dado do
// perfil removido (e SÓ o dele), e o initialize() que não mexe em quem já
// tem perfis. Tirar qualquer uma dessas linhas do profileService passava
// verde na suíte inteira. Aqui o serviço de verdade, com o armazenamento de
// verdade (localStorage falso do projeto).

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import { installFakeStorage } from '../testing/fakeStorage';
import { profileService } from './profileService';
import { SCOPED_BASES, scopedKeyFor } from './profileScope';

if (!globalThis.crypto?.subtle) {
    Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
}

const PERFIS = 'neostream_tv_profiles';
const PIN = '1234';

beforeEach(() => {
    installFakeStorage();
    // O profileService loga no console.error quando recusa; não polui a saída
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
    vi.restoreAllMocks();
});

/** O registro do perfil como está GRAVADO, não como o serviço devolve. */
function gravado(id: string): Record<string, unknown> | undefined {
    const raw = localStorage.getItem(PERFIS);
    if (!raw) return undefined;
    const data = JSON.parse(raw) as { profiles: Array<Record<string, unknown>> };
    return data.profiles.find(p => p.id === id);
}

/** Um valor em cada chave de dado (progresso, listas…) do perfil. */
function semearDados(profileId: string): void {
    for (const base of SCOPED_BASES) {
        localStorage.setItem(scopedKeyFor(base, profileId), `["dado de ${profileId}"]`);
    }
}

function dadosDe(profileId: string): Array<string | null> {
    return SCOPED_BASES.map(base => localStorage.getItem(scopedKeyFor(base, profileId)));
}

async function criar(nome: string, pin?: string): Promise<string> {
    const criado = await profileService.createProfile({ name: nome, avatar: 'A', pin });
    expect(criado, `o cenário precisa do perfil "${nome}"`).not.toBeNull();
    return (criado as { id: string }).id;
}

describe('PIN do perfil nunca vai pro armazenamento em texto claro', () => {
    // Com o PIN legível no localStorage, a trava de tentativas não serve de
    // nada: qualquer um com acesso ao aparelho lê o PIN do adulto.
    it('createProfile grava o SHA-256 do PIN, não o PIN', async () => {
        profileService.initialize();
        const id = await criar('Pai', PIN);

        const pin = gravado(id)?.pin;
        expect(pin).toMatch(/^[0-9a-f]{64}$/);
        expect(pin).not.toBe(PIN);
        expect(localStorage.getItem(PERFIS)).not.toContain(`"pin":"${PIN}"`);
        // e continua sendo o PIN dele: o certo abre, o errado não
        expect(await profileService.verifyPin(id, PIN)).toBe(true);
        expect(await profileService.verifyPin(id, '0000')).toBe(false);
    });

    it('updateProfile grava o SHA-256 do PIN novo, não o PIN', async () => {
        profileService.initialize();
        expect(await profileService.updateProfile('default', { pin: PIN })).toBe(true);

        const pin = gravado('default')?.pin;
        expect(pin).toMatch(/^[0-9a-f]{64}$/);
        expect(pin).not.toBe(PIN);
        expect(localStorage.getItem(PERFIS)).not.toContain(`"pin":"${PIN}"`);
        expect(await profileService.verifyPin('default', PIN)).toBe(true);
        expect(await profileService.verifyPin('default', '0000')).toBe(false);
    });
});

describe('deleteProfile', () => {
    // Excluir o perfil em que se está deixaria o app sem perfil ativo válido
    // e o dado dele apagado debaixo da tela aberta.
    it('recusa o perfil ATIVO, e o perfil e o dado dele ficam', async () => {
        profileService.initialize();
        const id = await criar('Visita');
        expect(profileService.setActiveProfile(id)).toBe(true);
        semearDados(id);

        expect(profileService.deleteProfile(id)).toBe(false);

        expect(profileService.getAllProfiles().some(p => p.id === id)).toBe(true);
        expect(profileService.getActiveProfile()?.id).toBe(id);
        expect(dadosDe(id).every(v => v !== null)).toBe(true);
    });

    // O Kids é a porta de entrada da criança: excluí-lo (mesmo de um perfil
    // adulto, sem estar nele) tiraria o modo Kids do aparelho.
    it('recusa o perfil Kids mesmo quando ele não é o ativo', () => {
        profileService.initialize();
        expect(profileService.getActiveProfile()?.id).toBe('default');
        semearDados('kids-default');

        expect(profileService.deleteProfile('kids-default')).toBe(false);

        const kids = profileService.getAllProfiles().find(p => p.id === 'kids-default');
        expect(kids?.isKids).toBe(true);
        expect(dadosDe('kids-default').every(v => v !== null)).toBe(true);
    });

    // Sem o purge, favoritos, "Continuar assistindo" e listas do perfil
    // excluído ficavam órfãos no localStorage (e na quota da TV).
    it('apaga TODAS as chaves de dado do perfil removido', async () => {
        profileService.initialize();
        const id = await criar('Visita');
        semearDados(id);
        expect(dadosDe(id).every(v => v !== null)).toBe(true);

        expect(profileService.deleteProfile(id)).toBe(true);

        expect(profileService.getAllProfiles().some(p => p.id === id)).toBe(false);
        expect(dadosDe(id)).toEqual(SCOPED_BASES.map(() => null));
    });

    // O outro lado: o purge é do perfil removido. O 'default' mora nas chaves
    // BASE — um purge com o id errado levaria o dado do dono da TV.
    it('não encosta no dado dos outros perfis (nem no do default, que mora nas chaves base)', async () => {
        profileService.initialize();
        const removido = await criar('Visita');
        const outro = await criar('Vovó');
        semearDados('default');
        semearDados('kids-default');
        semearDados(outro);
        semearDados(removido);

        expect(profileService.deleteProfile(removido)).toBe(true);

        expect(dadosDe('default').every(v => v === '["dado de default"]')).toBe(true);
        expect(dadosDe('kids-default').every(v => v === '["dado de kids-default"]')).toBe(true);
        expect(dadosDe(outro).every(v => v === `["dado de ${outro}"]`)).toBe(true);
    });

    it('id inexistente devolve false e não apaga nada', () => {
        profileService.initialize();
        semearDados('default');
        const antes = profileService.getAllProfiles().map(p => p.id);

        expect(profileService.deleteProfile('nao-existe')).toBe(false);

        expect(profileService.getAllProfiles().map(p => p.id)).toEqual(antes);
        expect(dadosDe('default').every(v => v !== null)).toBe(true);
    });
});

describe('initialize()', () => {
    it('no primeiro boot cria Principal (ativo) e Kids', () => {
        profileService.initialize();
        const perfis = profileService.getAllProfiles();
        expect(perfis.map(p => p.id)).toEqual(['default', 'kids-default']);
        expect(perfis.find(p => p.id === 'kids-default')?.isKids).toBe(true);
        expect(perfis.find(p => p.id === 'default')?.isKids).toBeFalsy();
        expect(profileService.getActiveProfile()?.id).toBe('default');
    });

    // Roda em todo boot e a cada abertura do gerenciador de perfis: se não
    // for idempotente, duplica os perfis ou devolve o ativo pro Principal —
    // e o Kids "vira" adulto só de reabrir a tela.
    it('é idempotente: rodar de novo não duplica, não troca o ativo e não desfaz edições', async () => {
        profileService.initialize();
        const id = await criar('Visita');
        expect(await profileService.updateProfile('default', { name: 'Sala' })).toBe(true);
        expect(profileService.setActiveProfile('kids-default')).toBe(true);
        const antes = localStorage.getItem(PERFIS);

        profileService.initialize();
        profileService.initialize();

        expect(localStorage.getItem(PERFIS)).toBe(antes);
        expect(profileService.getAllProfiles().map(p => p.id)).toEqual(['default', 'kids-default', id]);
        expect(profileService.getActiveProfile()?.id).toBe('kids-default');
    });
});
