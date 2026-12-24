// @vitest-environment jsdom
//
// 🔑 PIN de PERFIL esquecido não tinha saída (item 54).
//
// De outro perfil, entrar, editar e excluir o Principal pedem o PIN dele, e o
// teclado não tinha "Esqueci o PIN": a única saída era Configurações → Apagar
// dados → Conta e perfis, que leva login, playlists e todos os perfis.
//
// O resgate tira SÓ o PIN daquele perfil e pede a senha da conta IPTV (o
// segredo do dono, que a criança não tem). Cada senha errada conta na MESMA
// trava do PIN do perfil. E ele nunca abre uma porta que estava fechada: o
// PIN parental de sair do Kids continua vindo ANTES.
//
// Tela de verdade, serviços de verdade (localStorage do jsdom), teclas como a
// TV entrega.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, cleanup, fireEvent, screen, waitFor, act } from '@testing-library/react';
import { ProfileManager } from './ProfileManager';
import { profileService } from '../../services/profileService';
import { parentalService } from '../../services/parentalService';
import { storage } from '../../services/storage';

const ENTER = { key: 'Enter', keyCode: 13 };
const BAIXO = { key: 'ArrowDown', keyCode: 40 };
const DIREITA = { key: 'ArrowRight', keyCode: 39 };

const PIN_ADULTO = '1234';
const PIN_PARENTAL = '9090';
const SENHA = 'senha-do-provedor-9';
const FAVORITOS = '[{"id":1,"type":"movie","title":"Filme"}]';

function apertar(tecla: { key: string; keyCode: number }): void {
    fireEvent.keyDown(document.activeElement ?? document.body, tecla);
}

function digitar(pin: string): void {
    for (const d of pin) fireEvent.keyDown(window, { key: d, keyCode: 48 + Number(d) });
}

async function esvaziarEfeitos(): Promise<void> {
    await act(async () => { await Promise.resolve(); });
}

let fechou = false;

async function montar(): Promise<void> {
    fechou = false;
    render(<ProfileManager onClose={() => { fechou = true; }} />);
    await screen.findByText('Principal');
    await esvaziarEfeitos();
}

/** Principal com PIN, Kids na mão da criança, senha da conta salva. */
async function preparar(opcoes: { parental?: boolean; senhaSalva?: boolean } = {}): Promise<void> {
    const { parental = false, senhaSalva = true } = opcoes;
    profileService.initialize();
    // A conta já está salva quando o PIN nasce: é ela a dona do PIN
    if (senhaSalva) storage.saveCredentials({ url: 'http://prov.invalid', username: 'dono', password: SENHA });
    expect(await profileService.updateProfile('default', { pin: PIN_ADULTO })).toBe(true);
    if (parental) expect(await parentalService.set(PIN_PARENTAL)).toBe(true);
    localStorage.setItem('neostream_favorites', FAVORITOS);
    expect(profileService.setActiveProfile('kids-default')).toBe(true);
}

function botaoEsqueci(): HTMLElement | null {
    return screen.queryByText('Esqueci o PIN', { selector: 'button' });
}

/** Desce o teclado do PIN até o "Esqueci o PIN" (espera a condição, não uma contagem). */
function irAteEsqueci(): void {
    for (let passos = 0; !botaoEsqueci()?.classList.contains('tv-focused'); passos++) {
        if (passos > 10) throw new Error('o D-pad não chegou no "Esqueci o PIN"');
        apertar(BAIXO);
    }
}

function campoDaSenha(): HTMLInputElement {
    return screen.getByLabelText('Senha da conta IPTV') as HTMLInputElement;
}

function digitarSenha(valor: string): void {
    const campo = campoDaSenha();
    campo.focus();
    fireEvent.change(campo, { target: { value: valor } });
    fireEvent.keyDown(campo, { key: 'Enter', keyCode: 13 });
}

/** OK no card Principal (o focado ao abrir) → PIN do Principal → "Esqueci o PIN". */
async function abrirResgate(): Promise<void> {
    apertar(ENTER);
    await esvaziarEfeitos();
    irAteEsqueci();
    apertar(ENTER);
    await esvaziarEfeitos();
    expect(campoDaSenha()).toBeTruthy();
}

describe('ProfileManager — PIN de perfil esquecido (item 54)', () => {
    beforeEach(() => {
        localStorage.clear();
    });
    afterEach(() => {
        cleanup();
        localStorage.clear();
    });

    it('a senha da conta tira só o PIN do perfil e a troca de perfil segue', async () => {
        await preparar();
        await montar();
        await abrirResgate();

        // Senha errada: continua trancado e diz por quê
        digitarSenha('chute-da-crianca');
        expect(await screen.findByText(/não confere/)).toBeTruthy();
        expect(profileService.hasPin('default')).toBe(true);
        expect(fechou).toBe(false);
        await esvaziarEfeitos();

        digitarSenha(SENHA);

        await waitFor(() => expect(fechou).toBe(true));
        expect(profileService.hasPin('default')).toBe(false);
        expect(profileService.getActiveProfile()?.id).toBe('default');
        // Só o PIN saiu: favoritos e a conta ficam
        expect(localStorage.getItem('neostream_favorites')).toBe(FAVORITOS);
        expect(storage.getCredentials()?.password).toBe(SENHA);
    });

    it('o erro conta na trava do PIN do perfil: 5 senhas erradas e nem a certa passa', async () => {
        await preparar();
        await montar();
        await abrirResgate();

        for (let i = 0; i < 5; i++) {
            digitarSenha(`errada-${i}`);
            await waitFor(() => expect(campoDaSenha().value).toBe(''));
            await esvaziarEfeitos();
        }
        expect(profileService.travaDoPin('default').restanteMs()).toBeGreaterThan(0);

        digitarSenha(SENHA);
        await waitFor(() => expect(screen.getByText(/Muitas tentativas/)).toBeTruthy());
        expect(profileService.hasPin('default')).toBe(true);
        expect(fechou).toBe(false);
        expect(profileService.getActiveProfile()?.id).toBe('kids-default');
    });

    it('sem senha de conta salva e sem PIN parental não há "Esqueci o PIN"', async () => {
        await preparar({ senhaSalva: false });
        await montar();

        apertar(ENTER);
        await esvaziarEfeitos();

        expect(document.querySelector('.pin-overlay')).not.toBeNull();
        expect(botaoEsqueci()).toBeNull();
    });

    // O PIN parental vem ANTES: o resgate do PIN do perfil não é atalho pra
    // sair do Kids sem ele.
    it('com PIN parental, o Kids ainda passa por ele antes de chegar ao resgate', async () => {
        await preparar({ parental: true });
        await montar();

        apertar(ENTER);
        await esvaziarEfeitos();

        // Primeiro porta: o parental, sem "Esqueci o PIN" do perfil
        expect(screen.getByText(/Sair do modo Kids/)).toBeTruthy();
        expect(screen.queryByText('Perfil: Principal')).toBeNull();
        expect(botaoEsqueci()).toBeNull();

        digitar(PIN_PARENTAL);
        await screen.findByText('Perfil: Principal');
        await esvaziarEfeitos();
        expect(botaoEsqueci()).not.toBeNull();
        expect(profileService.getActiveProfile()?.id).toBe('kids-default');
    });

    // Sair do Kids não pede PIN: a criança entra com OUTRA conta IPTV (um teste
    // grátis). A senha dela não pode tirar o PIN do perfil do adulto.
    it('a senha de OUTRA conta, trocada com o Kids ativo, não resgata nem oferece o botão', async () => {
        await preparar();
        storage.saveCredentials({ url: 'http://outro.invalid', username: 'visitante', password: 'teste-gratis' });
        await montar();

        apertar(ENTER);
        await esvaziarEfeitos();

        expect(document.querySelector('.pin-overlay')).not.toBeNull();
        expect(botaoEsqueci()).toBeNull();
        expect(profileService.podeResgatarPin('default')).toBe(false);
        expect(profileService.resgatarPinComSenhaDaConta('default', 'teste-gratis')).toBe(false);
        expect(profileService.resgatarPinComSenhaDaConta('default', SENHA)).toBe(false);
        expect(profileService.hasPin('default')).toBe(true);
        expect(profileService.getActiveProfile()?.id).toBe('kids-default');
    });

    it('quem trocou de provedor recupera o resgate acertando o PIN uma vez', async () => {
        await preparar();
        storage.saveCredentials({ url: 'http://novo.invalid', username: 'dono', password: 'senha-nova' });
        expect(profileService.podeResgatarPin('default')).toBe(false);

        expect(await profileService.verifyPin('default', PIN_ADULTO)).toBe(true);

        expect(profileService.podeResgatarPin('default')).toBe(true);
        expect(profileService.resgatarPinComSenhaDaConta('default', 'senha-nova')).toBe(true);
        expect(profileService.hasPin('default')).toBe(false);
    });

    // PIN gravado numa versão sem o carimbo da conta: o primeiro boot depois da
    // atualização carimba com a conta que está salva então.
    it('PIN do formato antigo, sem carimbo, passa a valer para a conta de agora', async () => {
        profileService.initialize();
        storage.saveCredentials({ url: 'http://prov.invalid', username: 'dono', password: SENHA });
        await profileService.updateProfile('default', { pin: PIN_ADULTO });
        const antigo = JSON.parse(localStorage.getItem('neostream_tv_profiles')!);
        delete antigo.profiles.find((p: { id: string }) => p.id === 'default').pinConta;
        localStorage.setItem('neostream_tv_profiles', JSON.stringify(antigo));
        expect(profileService.podeResgatarPin('default')).toBe(false);

        profileService.initialize();

        expect(profileService.podeResgatarPin('default')).toBe(true);
        expect(profileService.resgatarPinComSenhaDaConta('default', SENHA)).toBe(true);
    });

    // O dono no Principal nunca digita o PIN dele: trocar provedor ou senha
    // enquanto ele está dentro não pode deixar o carimbo na conta velha.
    it.each([
        ['senha', { url: 'http://prov.invalid', username: 'dono', password: 'senha-nova' }],
        ['endereço', { url: 'http://novo-dns.invalid', username: 'dono', password: SENHA }],
    ])('dono com o Principal ativo troca de %s, abre Perfis, vai ao Kids e ainda resgata', async (_quem, conta) => {
        profileService.initialize();
        storage.saveCredentials({ url: 'http://prov.invalid', username: 'dono', password: SENHA });
        await profileService.updateProfile('default', { pin: PIN_ADULTO });
        storage.saveCredentials(conta);
        profileService.initialize(); // boot
        profileService.recarimbarPerfilAtivo(); // abrir Perfis por dentro (o perfil está aberto)
        expect(profileService.setActiveProfile('kids-default')).toBe(true);
        await montar();

        await abrirResgate();
        digitarSenha(conta.password);
        await esvaziarEfeitos();

        expect(profileService.hasPin('default')).toBe(false);
    });

    // Resíduo fechado: PIN antigo, TV sem conta no boot. Uma conta que entra
    // depois (teste grátis da criança) não pode virar a dona do PIN do adulto.
    it('PIN antigo migrado sem conta salva não é resgatado por conta que entra depois', async () => {
        profileService.initialize();
        storage.saveCredentials({ url: 'http://prov.invalid', username: 'dono', password: SENHA });
        await profileService.updateProfile('default', { pin: PIN_ADULTO });
        const antigo = JSON.parse(localStorage.getItem('neostream_tv_profiles')!);
        delete antigo.profiles.find((p: { id: string }) => p.id === 'default').pinConta;
        localStorage.setItem('neostream_tv_profiles', JSON.stringify(antigo));
        storage.clearCredentials();
        profileService.initialize(); // primeiro boot da versão nova, sem conta
        expect(profileService.setActiveProfile('kids-default')).toBe(true);
        storage.saveCredentials({ url: 'http://outro.invalid', username: 'visitante', password: 'teste-gratis' });
        await montar(); // abrir Perfis roda initialize de novo

        apertar(ENTER);
        await esvaziarEfeitos();

        expect(document.querySelector('.pin-overlay')).not.toBeNull();
        expect(botaoEsqueci()).toBeNull();
        expect(profileService.resgatarPinComSenhaDaConta('default', 'teste-gratis')).toBe(false);
        expect(profileService.hasPin('default')).toBe(true);
        expect(profileService.getActiveProfile()?.id).toBe('kids-default');
    });

    it('com PIN parental, o próprio PIN parental também resgata', async () => {
        await preparar({ parental: true, senhaSalva: false });
        await montar();

        apertar(ENTER);
        await esvaziarEfeitos();
        digitar(PIN_PARENTAL);
        await screen.findByText('Perfil: Principal');
        await esvaziarEfeitos();
        irAteEsqueci();
        apertar(ENTER);
        await esvaziarEfeitos();

        digitarSenha(PIN_PARENTAL);

        await waitFor(() => expect(fechou).toBe(true));
        expect(profileService.hasPin('default')).toBe(false);
        // O PIN parental continua valendo
        expect(parentalService.isSet()).toBe(true);
    });

    it('Voltar no resgate devolve o teclado do PIN, com o PIN do perfil intacto', async () => {
        await preparar();
        await montar();
        await abrirResgate();

        apertar({ key: 'XF86Back', keyCode: 10009 });
        await esvaziarEfeitos();

        expect(screen.getByText('Perfil: Principal')).toBeTruthy();
        expect(profileService.hasPin('default')).toBe(true);
        expect(fechou).toBe(false);
    });

    it('esquecer o PIN ao EDITAR o perfil abre a edição já sem o PIN', async () => {
        await preparar();
        await montar();

        apertar(DIREITA);  // card → "Editar"
        apertar(ENTER);
        await esvaziarEfeitos();
        irAteEsqueci();
        apertar(ENTER);
        await esvaziarEfeitos();
        digitarSenha(SENHA);

        await screen.findByText('Editar Perfil');
        expect(profileService.hasPin('default')).toBe(false);
        expect(screen.queryByText('🗑 Remover PIN')).toBeNull();
    });
});
