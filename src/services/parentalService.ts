// Controle parental (item 55).
//
// Um PIN único do APARELHO, separado do PIN de entrada de cada perfil: ele
// protege as duas portas de saída do modo Kids — abrir as Configurações e
// trocar de um perfil kids para um perfil adulto. Sem isso o gate Kids era
// decorativo: bastava abrir o gerenciador e clicar no perfil Principal, que
// nasce sem PIN nenhum.

import { writeRaw, removeKey } from './safeStorage';
import { criarTravaDePin, estaVazia, normalizarEstado, SEM_TRAVA, type EstadoTrava } from './pinLock';
import { storage } from './storage';
import { lerTabelaKids, gravarTabelaKids, escolhasDaLista, type EscolhasKids } from './kidsTabela';

const PIN_KEY = 'neostream_parental_pin';
const GATES_KEY = 'neostream_parental_gates';
const LOCK_KEY = 'neostream_parental_lock';
// O hash mora em localStorage de um aparelho doméstico e o espaço é de 4
// dígitos: o sal não torna isso forte, só impede que a mesma tabela sirva
// para todos os aparelhos. Isto é um obstáculo para criança, não um cofre.
const SALT = 'neostream-tv-parental-v1';

export interface ParentalGates {
    /** Pedir PIN pra abrir as Configurações */
    settings: boolean;
    /** Pedir PIN pra sair de um perfil kids */
    leaveKids: boolean;
}

const DEFAULT_GATES: ParentalGates = { settings: true, leaveKids: true };

export type { EscolhasKids };

// ---------------------------------------------------------------------------
// Limite de tentativas: 5 erros e a espera cresce (30s, 2min, 10min, 30min).
// A regra mora em pinLock (é a mesma do PIN de perfil, T048); aqui só o lugar
// onde o estado vive — a chave de sempre, no formato de sempre, para quem já
// estava em espera continuar em espera depois de atualizar o app.
// ---------------------------------------------------------------------------

function lerTrava(): EstadoTrava {
    try {
        const raw = localStorage.getItem(LOCK_KEY);
        return raw ? normalizarEstado(JSON.parse(raw)) : SEM_TRAVA;
    } catch {
        return SEM_TRAVA;
    }
}

function gravarTrava(estado: EstadoTrava): void {
    if (estaVazia(estado)) {
        removeKey(LOCK_KEY);
        return;
    }
    // Pelo safeStorage: com a quota cheia a gravação crua falhava muda, o
    // contador nunca persistia e o limite de 5 erros deixava de existir.
    writeRaw(LOCK_KEY, JSON.stringify(estado));
}

const trava = criarTravaDePin({ ler: lerTrava, gravar: gravarTrava });

async function hash(pin: string): Promise<string> {
    const data = new TextEncoder().encode(SALT + pin);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
        .map(b => b.toString(16).padStart(2, '0'))
        .join('');
}

export const parentalService = {
    /** Há PIN parental configurado neste aparelho? */
    isSet(): boolean {
        return !!localStorage.getItem(PIN_KEY);
    },

    /**
     * Grava o PIN. FALSE também quando não coube (quota cheia mesmo depois de
     * podar os caches): a tela não pode anunciar "PIN criado" para um PIN que
     * some no próximo boot — o controle parental ficaria desligado sem aviso.
     */
    async set(pin: string): Promise<boolean> {
        if (!/^\d{4}$/.test(pin)) return false;
        if (!writeRaw(PIN_KEY, await hash(pin)).ok) return false;
        // Quem consegue DEFINIR o PIN já provou que é o dono do aparelho
        gravarTrava(SEM_TRAVA);
        return true;
    },

    clear(): void {
        removeKey(PIN_KEY);
        gravarTrava(SEM_TRAVA);
    },

    /**
     * Confere o PIN. Sem PIN configurado retorna FALSE de propósito: quem
     * chama pergunta antes se o gate está ativo (isSet), e um verify
     * fail-open transforma "sem PIN" em "qualquer PIN serve".
     */
    async verify(pin: string): Promise<boolean> {
        const stored = localStorage.getItem(PIN_KEY);
        if (!stored) return false;
        // Em espera nem chega a comparar (a trava recusa antes do hash)
        return trava.conferir(async () => (await hash(pin)) === stored);
    },

    /**
     * Resgate do PIN esquecido (T073): a senha da conta IPTV salva no aparelho
     * remove o PIN — e SÓ o PIN (favoritos, histórico, perfis e a conta ficam).
     *
     * Não é "apagar tudo sem provar nada": esse caminho lateral foi fechado de
     * propósito no "Apagar dados → Conta e perfis". A senha do provedor é o
     * segredo do dono do aparelho, que a criança no perfil Kids não tem — e
     * cada senha errada conta no MESMO limite de tentativas do PIN.
     */
    resgatarComSenhaDaConta(senha: string): boolean {
        if (!this.isSet()) return false;
        if (this.travaRestanteMs() > 0) return false;
        const esperada = storage.getCredentials()?.password || '';
        if (esperada && senha === esperada) {
            this.clear();
            return true;
        }
        trava.registrarErro();
        return false;
    },

    /** Há PIN pra resgatar e senha de conta pra conferir? Sem ela, não há resgate. */
    podeResgatar(): boolean {
        return this.isSet() && !!storage.getCredentials()?.password;
    },

    /** Quanto falta da espera, em ms. 0 = pode tentar. */
    travaRestanteMs(): number {
        return trava.restanteMs();
    },

    /** Quantas tentativas ainda restam antes da próxima espera. */
    tentativasRestantes(): number {
        return trava.tentativasRestantes();
    },

    getGates(): ParentalGates {
        try {
            const raw = localStorage.getItem(GATES_KEY);
            return raw ? { ...DEFAULT_GATES, ...JSON.parse(raw) } : DEFAULT_GATES;
        } catch {
            return DEFAULT_GATES;
        }
    },

    /** FALSE quando a trava não coube: a tela mantém o estado anterior. */
    setGates(gates: Partial<ParentalGates>): boolean {
        return writeRaw(GATES_KEY, JSON.stringify({ ...this.getGates(), ...gates })).ok;
    },

    /** O que o adulto liberou/bloqueou para este perfil Kids nesta lista. */
    getKidsEscolhas(perfilId: string, listaId: string, reserva?: string): EscolhasKids {
        return escolhasDaLista(lerTabelaKids(), perfilId, listaId, reserva);
    },

    /**
     * Guarda a escolha de UMA categoria ('padrao' apaga a escolha e volta à
     * regra de fábrica). FALSE quando não coube: a tela mantém o estado.
     */
    setKidsEscolha(perfilId: string, listaId: string, chave: string, estado: 'liberar' | 'bloquear' | 'padrao', reserva?: string, bloqueiosDaOrigem: readonly string[] = []): boolean {
        if (!chave) return false;
        const tabela = lerTabelaKids();
        // Sem entrada nova, parte do que já estava valendo pela chave antiga
        const atual = escolhasDaLista(tabela, perfilId, listaId, reserva);
        // Os bloqueios que a tela já mostrava vindos da origem passam a ser da escolha própria
        const bloqueios = Array.from(new Set([...atual.bloqueadas, ...bloqueiosDaOrigem]));
        const liberadas = atual.liberadas.filter(c => c !== chave && !bloqueios.includes(c));
        const bloqueadas = bloqueios.filter(c => c !== chave);
        if (estado === 'liberar') liberadas.push(chave);
        if (estado === 'bloquear') bloqueadas.push(chave);
        tabela[perfilId] = { ...tabela[perfilId], [listaId]: { liberadas, bloqueadas } };
        return gravarTabelaKids(tabela);
    },

    /** O PIN é exigido pra esta porta agora? */
    requires(gate: keyof ParentalGates): boolean {
        return this.isSet() && this.getGates()[gate];
    },
};
