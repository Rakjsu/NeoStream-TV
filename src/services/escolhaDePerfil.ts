// "Quem está assistindo?" ao ligar a TV (item 57).
//
// O app cria sozinho Principal + Kids, então contar "mais de um perfil"
// perguntaria a todo mundo, toda noite. Só pergunta quando a escolha tem o
// que decidir: um perfil além do par automático, ou algum perfil com PIN
// (sem a pergunta o último perfil entra direto, PIN ou não).

import { profileService } from './profileService';
import { removeKey, writeRaw } from './safeStorage';

const KEY = 'neostream_ask_profile_on_boot';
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
};
