// "Quem está assistindo?" ao ligar a TV (item 57).
//
// O app cria sozinho Principal + Kids, então contar "mais de um perfil"
// perguntaria a todo mundo, toda noite. Só pergunta quando a escolha tem o
// que decidir: um perfil além do par automático, ou algum perfil com PIN
// (sem a pergunta o último perfil entra direto, PIN ou não).

import { profileService } from './profileService';
import { removeKey, writeRaw } from './safeStorage';

const KEY = 'neostream_ask_profile_on_boot';
/** Marca de uso único: o app se recarregou sozinho, a pessoa continua a mesma. */
const MARCA_RECARGA = 'neostream_reload_keep_profile';
/** Marca de uso único: a recarga veio da TROCA de playlist (não deve abrir o player sozinho). */
const MARCA_TROCA = 'neostream_reload_switch_playlist';
/** Os dois perfis que o profileService cria no primeiro uso. */
const PERFIS_AUTOMATICOS = 2;

export const escolhaDePerfil = {
    /** A opção das Configurações. Ligada por padrão: só aparece quando há o que escolher. */
    get(): boolean {
        return localStorage.getItem(KEY) !== '0';
    },

    set(on: boolean): void {
        if (on) removeKey(KEY);
        else writeRaw(KEY, '0');
    },

    devePerguntar(): boolean {
        if (!this.get()) return false;
        const perfis = profileService.getAllProfiles();
        return perfis.length > PERFIS_AUTOMATICOS || perfis.some(p => !!p.pin);
    },

    /**
     * Recarrega o app por dentro (trocar de playlist, restaurar ponto, 🔴 na
     * rede): quem já entrou não escolhe perfil nem digita PIN de novo. A marca
     * vive no sessionStorage e é lida UMA vez no boot seguinte.
     */
    recarregar(opcoes: { trocaDePlaylist?: boolean } = {}): void {
        try {
            if (opcoes.trocaDePlaylist) sessionStorage.setItem(MARCA_TROCA, '1');
        } catch { /* sem marca, o player pode abrir */ }
        try { sessionStorage.setItem(MARCA_RECARGA, '1'); } catch { /* sem marca, só pergunta de novo */ }
        window.location.reload();
    },

    /** O boot veio de um recarregar()? Só lê (o render pode rodar duas vezes). */
    veioDeRecarga(): boolean {
        try { return sessionStorage.getItem(MARCA_RECARGA) === '1'; } catch { return false; }
    },

    /** A recarga veio da troca de playlist? Só lê. */
    veioDeTrocaDePlaylist(): boolean {
        try { return sessionStorage.getItem(MARCA_TROCA) === '1'; } catch { return false; }
    },

    /** Gasta a marca: o próximo boot (app fechado e aberto) volta a perguntar. */
    gastarMarcaDeRecarga(): void {
        try { sessionStorage.removeItem(MARCA_TROCA); } catch { /* nada a gastar */ }
        try { sessionStorage.removeItem(MARCA_RECARGA); } catch { /* nada a gastar */ }
    },
};
