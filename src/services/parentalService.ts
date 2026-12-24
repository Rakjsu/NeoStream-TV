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

const PIN_KEY = 'neostream_parental_pin';
const GATES_KEY = 'neostream_parental_gates';
const LOCK_KEY = 'neostream_parental_lock';
const KIDS_CATS_KEY = 'neostream_kids_categorias';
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

/**
 * A escolha do adulto para as categorias de UM perfil Kids em UMA lista.
 * As chaves são o nome normalizado da categoria, não o id: o id muda de
 * provedor para provedor (e de lista para lista), o nome é o que o adulto vê.
 */
export interface EscolhasKids {
    liberadas: string[];
    bloqueadas: string[];
}

type TabelaKids = Record<string, Record<string, EscolhasKids>>;

function listaDeTexto(valor: unknown): string[] {
    return Array.isArray(valor) ? valor.filter((v): v is string => typeof v === 'string') : [];
}

function lerTabelaKids(): TabelaKids {
    try {
        const bruto: unknown = JSON.parse(localStorage.getItem(KIDS_CATS_KEY) || '{}');
        const tabela: TabelaKids = {};
        if (!bruto || typeof bruto !== 'object') return tabela;
        for (const [perfil, listas] of Object.entries(bruto as Record<string, unknown>)) {
            if (!listas || typeof listas !== 'object') continue;
            tabela[perfil] = {};
            for (const [lista, escolhas] of Object.entries(listas as Record<string, unknown>)) {
                const e = (escolhas || {}) as Record<string, unknown>;
                tabela[perfil][lista] = { liberadas: listaDeTexto(e.liberadas), bloqueadas: listaDeTexto(e.bloqueadas) };
            }
        }
        return tabela;
    } catch {
        return {};
    }
}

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

    /** Bloqueios que o adulto fez neste perfil Kids em OUTRAS listas dele. */
    bloqueiosDeOutrasListas(perfilId: string, listaId: string): string[] {
        const outras = Object.entries(lerTabelaKids()[perfilId] ?? {}).filter(([lista]) => lista !== listaId);
        return Array.from(new Set(outras.flatMap(([, e]) => e.bloqueadas)));
    },

    /** Cópia das escolhas do perfil, lista a lista (para o editor saber como estava ao abrir). */
    getKidsTabela(perfilId: string): Record<string, EscolhasKids> {
        const copia: Record<string, EscolhasKids> = {};
        for (const [lista, e] of Object.entries(lerTabelaKids()[perfilId] ?? {})) {
            copia[lista] = { liberadas: [...e.liberadas], bloqueadas: [...e.bloqueadas] };
        }
        return copia;
    },

    /**
     * O que vale para este perfil Kids nesta lista. Liberar vale só na lista onde o adulto
     * liberou; bloquear vale em todas as listas do perfil (lista nova, endereço novo, outra
     * conta: o que ele bloqueou não volta a aparecer), menos o que esta lista liberou de
     * propósito.
     */
    getKidsEscolhas(perfilId: string, listaId: string): EscolhasKids {
        return this.escolhasDe(lerTabelaKids()[perfilId] ?? {}, listaId);
    },

    /** A mesma regra de getKidsEscolhas, sobre uma cópia da tabela do perfil (getKidsTabela). */
    escolhasDe(tabelaDoPerfil: Record<string, EscolhasKids>, listaId: string): EscolhasKids {
        const propria = tabelaDoPerfil[listaId] ?? { liberadas: [], bloqueadas: [] };
        const bloqueadas = new Set(propria.bloqueadas);
        for (const [lista, e] of Object.entries(tabelaDoPerfil)) {
            if (lista === listaId) continue;
            for (const c of e.bloqueadas) if (!propria.liberadas.includes(c)) bloqueadas.add(c);
        }
        return { liberadas: propria.liberadas, bloqueadas: Array.from(bloqueadas) };
    },

    /**
     * Anota a lista ativa na tabela do perfil, mesmo sem nenhuma escolha: assim, quando o adulto
     * liberar algo noutra lista, esta (que pode não estar mais no cadastro de playlists, como
     * quem alterna de provedor por sair e entrar) também guarda o bloqueio.
     */
    registrarListaKids(perfilId: string, listaId: string): boolean {
        const tabela = lerTabelaKids();
        if (tabela[perfilId]?.[listaId]) return true;
        tabela[perfilId] = { ...tabela[perfilId], [listaId]: { liberadas: [], bloqueadas: [] } };
        return writeRaw(KIDS_CATS_KEY, JSON.stringify(tabela)).ok;
    },

    /**
     * Devolve a categoria, em TODAS as listas do perfil, ao que `antes` (getKidsTabela) guardava:
     * o adulto apertou OK por engano e desfez, e o que o primeiro OK mexeu nas outras listas volta.
     */
    restaurarKidsChave(perfilId: string, chave: string, antes: Record<string, EscolhasKids>): boolean {
        if (!chave) return false;
        const tabela = lerTabelaKids();
        const atuais = tabela[perfilId] ?? {};
        const listas = new Set([...Object.keys(atuais), ...Object.keys(antes)]);
        const novo: Record<string, EscolhasKids> = { ...atuais };
        for (const lista of listas) {
            const a = atuais[lista] ?? { liberadas: [], bloqueadas: [] };
            const liberadas = a.liberadas.filter(c => c !== chave);
            const bloqueadas = a.bloqueadas.filter(c => c !== chave);
            if (antes[lista]?.liberadas.includes(chave)) liberadas.push(chave);
            if (antes[lista]?.bloqueadas.includes(chave)) bloqueadas.push(chave);
            novo[lista] = { liberadas, bloqueadas };
        }
        tabela[perfilId] = novo;
        return writeRaw(KIDS_CATS_KEY, JSON.stringify(tabela)).ok;
    },

    /**
     * Guarda a escolha de UMA categoria ('padrao' apaga a escolha e volta à
     * regra de fábrica). FALSE quando não coube: a tela mantém o estado.
     * Esconder a categoria (bloquear, ou tirar a liberação que ela tinha) apaga a liberação das
     * outras listas do perfil: bloquear vale em todas. Tirar o bloqueio que esta lista guardava
     * faz as outras listas (as de `outrasListas` e as já anotadas na tabela) guardarem o seu num
     * único gravar: liberar vale só nesta lista.
     */
    setKidsEscolha(perfilId: string, listaId: string, chave: string, estado: 'liberar' | 'bloquear' | 'padrao', outrasListas: string[] = []): boolean {
        if (!chave) return false;
        const tabela = lerTabelaKids();
        const atual = tabela[perfilId]?.[listaId] ?? { liberadas: [], bloqueadas: [] };
        const liberadas = atual.liberadas.filter(c => c !== chave);
        const bloqueadas = atual.bloqueadas.filter(c => c !== chave);
        if (estado === 'liberar') liberadas.push(chave);
        if (estado === 'bloquear') bloqueadas.push(chave);
        const soltou = estado !== 'bloquear' && atual.bloqueadas.includes(chave);
        const escondeu = estado === 'bloquear' || (estado === 'padrao' && atual.liberadas.includes(chave));
        const todasAsOutras = Array.from(new Set([...outrasListas, ...Object.keys(tabela[perfilId] ?? {})])).filter(o => o !== listaId);
        // Quando o bloqueio passa a ficar escrito nas outras, esta lista precisa da liberação escrita
        if (soltou && estado === 'padrao' && todasAsOutras.length > 0) liberadas.push(chave);
        tabela[perfilId] = { ...tabela[perfilId], [listaId]: { liberadas, bloqueadas } };
        if (soltou) {
            for (const outra of todasAsOutras) {
                const o = tabela[perfilId]?.[outra] ?? { liberadas: [], bloqueadas: [] };
                if (o.liberadas.includes(chave) || o.bloqueadas.includes(chave)) continue;
                tabela[perfilId] = { ...tabela[perfilId], [outra]: { liberadas: o.liberadas, bloqueadas: [...o.bloqueadas, chave] } };
            }
        } else if (escondeu) {
            for (const outra of Object.keys(tabela[perfilId] ?? {})) {
                if (outra === listaId) continue;
                const o = tabela[perfilId][outra];
                if (!o.liberadas.includes(chave)) continue;
                tabela[perfilId] = { ...tabela[perfilId], [outra]: { liberadas: o.liberadas.filter(c => c !== chave), bloqueadas: o.bloqueadas } };
            }
        }
        return writeRaw(KIDS_CATS_KEY, JSON.stringify(tabela)).ok;
    },

    /** O PIN é exigido pra esta porta agora? */
    requires(gate: keyof ParentalGates): boolean {
        return this.isSet() && this.getGates()[gate];
    },
};
