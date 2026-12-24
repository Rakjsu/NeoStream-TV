// Xtream Codes API Client - Ported from NeoStream IPTV

import type { AuthResponse, LiveStream, VODStream, Series, Category, SeriesInfo } from '../types';

type VodMovieData = Record<string, unknown>;

function trimTrailingSlash(value: string): string {
    return value.endsWith('/') ? value.slice(0, -1) : value;
}

function ensureProtocol(value: string): string {
    const trimmed = value.trim();
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    if (trimmed.startsWith('//')) return `http:${trimmed}`;
    return `http://${trimmed}`;
}

/**
 * Limpa a URL do servidor: tira `/player_api.php`, query string e barra final.
 * Exportada porque o Login precisa GUARDAR a versão limpa — colar o link m3u
 * inteiro (o que o provedor manda no WhatsApp) deixava usuário e senha
 * legíveis no campo Servidor pra sempre.
 */
export function normalizarUrlDoServidor(input: string): string {
    return normalizeServerUrl(input);
}

function normalizeServerUrl(input: string): string {
    const withoutSpaces = input.trim().replace(/\s+/g, '');
    if (!withoutSpaces) {
        throw new ErroDeLogin('url', 'Invalid URL');
    }

    let parsed: URL;
    try {
        parsed = new URL(ensureProtocol(withoutSpaces));
    } catch {
        throw new ErroDeLogin('url', 'Invalid URL');
    }

    parsed.username = '';
    parsed.password = '';
    parsed.search = '';
    parsed.hash = '';

    const lowerPath = parsed.pathname.toLowerCase();
    if (lowerPath.endsWith('/player_api.php')) {
        parsed.pathname = parsed.pathname.slice(0, -'/player_api.php'.length) || '/';
    } else if (lowerPath.endsWith('/get.php')) {
        parsed.pathname = parsed.pathname.slice(0, -'/get.php'.length) || '/';
    } else if (lowerPath.endsWith('/xmltv.php')) {
        parsed.pathname = parsed.pathname.slice(0, -'/xmltv.php'.length) || '/';
    }

    return trimTrailingSlash(parsed.toString());
}

/**
 * Portas típicas de painel Xtream por protocolo. Trocar só o esquema mantendo
 * a porta quase nunca funciona: HTTP costuma ser 8080/8000 e TLS 443/8443.
 */
const PORTA_ALTERNATIVA: Record<string, Record<string, string>> = {
    'https:': { '8080': '8443', '80': '443', '8000': '8443' },
    'http:': { '8443': '8080', '443': '80' },
};

function getAlternateProtocolUrl(baseUrl: string): string | null {
    const parsed = new URL(baseUrl);
    const destino = parsed.protocol === 'http:' ? 'https:'
        : parsed.protocol === 'https:' ? 'http:'
            : null;
    if (!destino) return null;
    const portaAtual = parsed.port;
    parsed.protocol = destino;
    // O setter de protocol só limpa a porta quando ela é a padrão do novo
    // esquema; sem isto, https://painel:8080 continuava apontando pra 8080
    const nova = portaAtual ? PORTA_ALTERNATIVA[destino]?.[portaAtual] : undefined;
    if (nova) parsed.port = nova;
    return trimTrailingSlash(parsed.toString());
}

/**
 * O usuário digitou HTTPS e a conexão acabou em HTTP? Nesse caso a senha
 * trafega em texto claro na URL de toda requisição — e ele precisa saber.
 */
export function foiRebaixadoParaHttp(pedido: string, efetivo: string): boolean {
    try {
        return new URL(pedido).protocol === 'https:' && new URL(efetivo).protocol === 'http:';
    } catch {
        return false;
    }
}

function buildApiUrl(
    baseUrl: string,
    username: string,
    password: string,
    action?: string,
    params: Record<string, string> = {}
): URL {
    const apiUrl = new URL(`${trimTrailingSlash(baseUrl)}/player_api.php`);
    apiUrl.searchParams.set('username', username);
    apiUrl.searchParams.set('password', password);
    if (action) {
        apiUrl.searchParams.set('action', action);
    }
    for (const [key, value] of Object.entries(params)) {
        apiUrl.searchParams.set(key, value);
    }
    return apiUrl;
}

/**
 * Listagens de catálogo guardadas em MEMÓRIA por alguns minutos.
 *
 * O app troca de página por render condicional: sair de Filmes e voltar
 * remonta e refaz o fetch. Home busca canais+filmes+séries, Filmes busca de
 * novo, a busca global dispara mais seis em paralelo — tudo isso do mesmo
 * provedor, com a mesma resposta, em segundos. Numa TV isso é banda, memória e
 * uma conexão simultânea da conta a cada vez.
 *
 * Fica em memória de propósito: o catálogo PERSISTIDO (catalogCache) é outra
 * coisa, serve pro boot instantâneo e tem poda e teto próprios.
 */
const CATALOG_TTL_MS = 5 * 60 * 1000;
/** Catálogo grande em rede lenta: o servidor tem o prazo de sempre (30 s) para
 *  COMEÇAR a responder; o download, andando, ganha um teto folgado, mas parado
 *  por PRAZO_OCIOSO_LISTAGEM_MS sem receber nada é conexão morta. */
const PRAZO_CABECALHO_LISTAGEM_MS = 30000;
const PRAZO_OCIOSO_LISTAGEM_MS = 30000;
const PRAZO_TOTAL_LISTAGEM_MS = 3 * 60 * 1000;
const catalogoMemoria = new Map<string, { at: number; data: unknown; relogio: ReturnType<typeof setTimeout> }>();
/** Requisições em voo: dois pedidos iguais ao mesmo tempo viram um só. */
const emVoo = new Map<string, Promise<unknown>>();

/**
 * Outros caches que guardam AS MESMAS listas e precisam cair junto.
 *
 * Registro em vez de import direto porque a dependencia so existe no sentido
 * contrario (searchCatalog importa api); importar de volta faria ciclo.
 */
const aoLimpar = new Set<() => void>();

/** Registra um cache que segue o ciclo de vida do catalogo. */
export function aoLimparCacheDeCatalogo(limpar: () => void): void {
    aoLimpar.add(limpar);
}

/** Descarta tudo (troca de provedor, logout). */
export function limparCacheDeCatalogo(): void {
    catalogoMemoria.forEach(entrada => clearTimeout(entrada.relogio));
    catalogoMemoria.clear();
    emVoo.clear();
    aoLimpar.forEach(limpar => limpar());
}

/**
 * Confere o que o provedor devolveu para uma LISTAGEM. Painel Xtream responde
 * 200 com coisas que não são lista: null/false/{} quando não tem aquele
 * conteúdo (vira lista vazia, senão a Home, que busca três listas juntas,
 * perderia as três fileiras), um objeto de chaves numéricas, ou o bloco
 * user_info quando recusa a conta no meio da sessão. Sem esta conferência o
 * objeto ia direto pro render (streams.filter) e derrubava o app inteiro.
 */
export function normalizarListagem<T>(data: unknown): T[] {
    return garantirNomes(extrairLista<T>(data));
}

function extrairLista<T>(data: unknown): T[] {
    if (Array.isArray(data)) return data as T[];
    if (data == null || data === false || data === '') return [];
    if (typeof data === 'object') {
        const objeto = data as Record<string, unknown>;
        const chaves = Object.keys(objeto);
        if (chaves.length === 0) return [];
        if ('user_info' in objeto) throw new Error('O provedor recusou a lista. Confira a conta.');
        if (chaves.every(chave => /^\d+$/.test(chave))) return Object.values(objeto) as T[];
    }
    throw new Error('Resposta inválida do provedor.');
}

/**
 * Nome que vem nulo ou numérico (o filme "1917") vira texto na entrada: as
 * páginas fazem name.toLowerCase()/replace e uma só linha ruim derrubava a tela.
 * Só toca no item que precisa, para não pagar nada no caso normal.
 */
function garantirNomes<T>(lista: T[]): T[] {
    for (const item of lista) {
        const registro = item as { name?: unknown } | null;
        if (registro && typeof registro === 'object' && 'name' in registro && typeof registro.name !== 'string') {
            registro.name = registro.name == null ? '' : String(registro.name);
        }
    }
    return lista;
}

/**
 * Trecho de conta (usuário/senha) para o CAMINHO de um endereço de vídeo.
 * Só codifica o que quebra o endereço (% # ? / \\ e espaço): usuário que é
 * e-mail continua com o @ cru, como toca hoje.
 */
function trechoDaConta(valor: string): string {
    return valor.replace(/[%#?/\\ ]/g, caractere => encodeURIComponent(caractere));
}

/** Mensagem do erro de `authenticate` cancelado por quem chamou. */
export const AUTENTICACAO_CANCELADA = 'Conexão cancelada.';

/**
 * Por que o `authenticate` falhou, para quem mostra a tela decidir o texto no
 * idioma da pessoa sem ler a mensagem (que é só diagnóstico, em português).
 * `recusado` = o provedor respondeu HTTP de erro que não é 401 (403 pode ser
 * firewall ou limite de conexões): quem usa isto não pode apagar a credencial.
 */
export type CodigoDeErroDeLogin = 'credencial' | 'recusado' | 'rede' | 'tempo' | 'url' | 'resposta' | 'cancelado';

export class ErroDeLogin extends Error {
    readonly codigo: CodigoDeErroDeLogin;
    readonly status?: number;
    constructor(codigo: CodigoDeErroDeLogin, message: string, status?: number) {
        super(message);
        // Pacote legado (ES5) quebra o instanceof de subclasse de Error sem isto
        Object.setPrototypeOf(this, ErroDeLogin.prototype);
        this.codigo = codigo;
        this.status = status;
        this.name = 'ErroDeLogin';
    }
}

class XtreamAPI {
    private baseUrl: string = '';
    private username: string = '';
    private password: string = '';
    /** Diferença (ms) entre o relógio local do provedor e o epoch — o
     *  timeshift do Xtream pede a hora no FUSO DO PROVEDOR. */
    private providerOffsetMs: number = 0;

    /**
     * Igual ao makeRequest, mas com cache em memória e deduplicação.
     * Só pras LISTAGENS de catálogo, que são grandes e mudam devagar.
     */
    private async listagem<T>(action: string): Promise<T[]> {
        const chave = `${this.baseUrl}|${this.username}|${action}`;
        const guardado = catalogoMemoria.get(chave);
        if (guardado) {
            if (Date.now() - guardado.at < CATALOG_TTL_MS) return guardado.data as T[];
            // Vencida: DESCARTAR, não só ignorar. Ignorar deixava o catálogo
            // antigo inteiro na memória — numa TV de 1 GB, uma lista de filmes
            // que ninguém vai mais ler.
            clearTimeout(guardado.relogio);
            catalogoMemoria.delete(chave);
        }
        const jaPedido = emVoo.get(chave);
        if (jaPedido) return jaPedido as Promise<T[]>;

        const pedido = this.makeRequest<unknown>(action, {}, PRAZO_CABECALHO_LISTAGEM_MS, PRAZO_TOTAL_LISTAGEM_MS, true)
            .then(bruto => {
                // Só entra na memória o que passou na conferência
                const data = normalizarListagem<T>(bruto);
                // Sem novo pedido a entrada vencida nunca saía: numa TV ligada
                // a noite toda, filmes e séries ficavam parados na memória.
                const relogio = setTimeout(() => {
                    if (catalogoMemoria.get(chave)?.relogio === relogio) catalogoMemoria.delete(chave);
                }, CATALOG_TTL_MS);
                catalogoMemoria.set(chave, { at: Date.now(), data, relogio });
                return data;
            })
            .finally(() => emVoo.delete(chave));
        emVoo.set(chave, pedido as Promise<unknown>);
        return pedido;
    }

    /**
     * @param timeoutMs prazo para o servidor começar a responder (cabeçalhos)
     * @param tetoMs prazo para o corpo terminar de chegar, contado a partir dos
     * cabeçalhos; sem ele vale o mesmo `timeoutMs` (pedido pequeno).
     * @param listagem corpo lido com prazo por pedaço e corpo vazio = null
     */
    private async makeRequest<T>(action: string, params: Record<string, string> = {}, timeoutMs = 30000, tetoMs = timeoutMs, listagem = false): Promise<T> {
        const url = buildApiUrl(this.baseUrl, this.username, this.password, action, params);

        const controller = new AbortController();
        let timeoutId = setTimeout(() => controller.abort(), timeoutMs);
        let tetoId: ReturnType<typeof setTimeout> | undefined;

        try {
            const response = await fetch(url.toString(), {
                method: 'GET',
                signal: controller.signal,
                headers: {
                    'Accept': 'application/json',
                },
            });

            // Cabeçalhos chegaram: o servidor respondeu. O que falta é baixar,
            // que numa rede lenta leva mais que o prazo de resposta.
            clearTimeout(timeoutId);
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            }

            if (!listagem || !response.body) {
                timeoutId = setTimeout(() => controller.abort(), tetoMs);
                return await response.json();
            }

            // Listagem grande: o teto vale pro todo, mas conexão que morreu no
            // meio do download não pode segurar a tela por 3 min. O fluxo só
            // repassa os pedaços (não ficam guardados em JavaScript) e
            // reinicia o cronômetro a cada um.
            tetoId = setTimeout(() => controller.abort(), tetoMs);
            const reiniciar = () => {
                clearTimeout(timeoutId);
                timeoutId = setTimeout(() => controller.abort(), PRAZO_OCIOSO_LISTAGEM_MS);
            };
            reiniciar();
            const leitor = response.body.getReader();
            // Só corpo vazio (ou em branco) vira lista vazia; JSON cortado no
            // meio tem a mesma mensagem de erro e NÃO pode virar [].
            let temConteudo = false;
            const marcarConteudo = (pedaco: Uint8Array) => {
                for (let i = 0; i < pedaco.length; i++) {
                    const b = pedaco[i];
                    if (b !== 32 && b !== 9 && b !== 10 && b !== 13) { temConteudo = true; return; }
                }
            };
            const fluxo = new ReadableStream<Uint8Array>({
                pull(destino) {
                    return leitor.read().then(({ done, value }) => {
                        if (done) destino.close();
                        else {
                            reiniciar();
                            if (!temConteudo) marcarConteudo(value);
                            destino.enqueue(value);
                        }
                    });
                },
                cancel() {
                    return leitor.cancel();
                },
            });
            try {
                return await new Response(fluxo).json();
            } catch (erro) {
                if (!(erro instanceof SyntaxError)) throw erro;
                // Painel sem aquele conteúdo responde 200 com corpo vazio
                if (!temConteudo) return null as T;
                throw new Error('Resposta inválida do provedor.');
            }
        } catch (error: unknown) {
            // No navegador, o fluxo repassado perde o AbortError original e o
            // json() rejeita com "Failed to fetch": só os prazos abortam este
            // controller, então ele é quem diz que foi prazo.
            if (controller.signal.aborted || (error instanceof Error && error.name === 'AbortError')) {
                throw new Error('Tempo esgotado. O servidor demorou muito para responder.');
            }
            throw error;
        } finally {
            clearTimeout(timeoutId);
            clearTimeout(tetoId);
        }
    }

    private async fetchAuth(baseUrl: string, username: string, password: string, signal: AbortSignal): Promise<AuthResponse> {
        const apiUrl = buildApiUrl(baseUrl, username, password);

        const response = await fetch(apiUrl.toString(), {
            signal,
            headers: {
                'Accept': 'application/json, text/plain, */*',
            },
        });

        if (!response.ok) {
            throw new ErroDeLogin(response.status === 401 ? 'credencial' : response.status === 0 ? 'rede' : 'recusado', `HTTP ${response.status}: ${response.statusText}`, response.status);
        }

        const text = await response.text();

        if (!text || text.trim() === '') {
            throw new ErroDeLogin('resposta', 'Servidor retornou resposta vazia. Verifique a URL do servidor.');
        }

        if (text.trim().startsWith('<')) {
            throw new ErroDeLogin('resposta', 'Servidor retornou página de erro. Verifique a URL.');
        }

        let data: AuthResponse;
        try {
            data = JSON.parse(text);
        } catch {
            throw new ErroDeLogin('resposta', 'Resposta inválida do servidor (não é JSON)');
        }

        if (data?.user_info && data.user_info.auth === 0) {
            throw new ErroDeLogin('credencial', 'Usuário ou senha incorretos');
        }

        if (!data?.user_info) {
            throw new ErroDeLogin('resposta', 'Resposta inválida do servidor');
        }

        return data;
    }

    /**
     * Diferença entre a hora de parede do provedor e o UTC, aprendida no
     * login. Usada pra ler horários de EPG que vêm sem fuso.
     */
    getProviderOffsetMs(): number {
        return this.providerOffsetMs;
    }

    /** URL que a autenticação REALMENTE usou (pode diferir da digitada). */
    getBaseUrl(): string {
        return this.baseUrl;
    }

    /**
     * @param cancelar sinal de quem chamou (o boot, quando o usuário aperta
     * Voltar no spinner ou uma conferência mais nova toma o lugar): aborta a
     * tentativa em voo, NÃO passa pro outro protocolo — cancelar é desistir,
     * não "tentar a próxima" — e rejeita mesmo que a resposta chegue depois.
     */
    async authenticate(url: string, username: string, password: string, cancelar?: AbortSignal): Promise<AuthResponse> {
        const baseUrl = normalizeServerUrl(url);
        const alternateBaseUrl = getAlternateProtocolUrl(baseUrl);
        const candidateUrls = alternateBaseUrl ? [baseUrl, alternateBaseUrl] : [baseUrl];

        try {
            let lastError: unknown;

            for (const candidateUrl of candidateUrls) {
                if (cancelar?.aborted) break;
                // Um deadline POR tentativa: com um único cronômetro de 15s
                // para as duas, a primeira consumia tudo e a segunda nascia
                // abortada — o fallback nunca chegava a acontecer
                const controller = new AbortController();
                const timeoutId = setTimeout(() => controller.abort(), 15000);
                // O ouvinte vive o tempo DESTA tentativa: sai no finally
                const repassarCancelamento = () => controller.abort();
                cancelar?.addEventListener('abort', repassarCancelamento);
                try {
                    const data = await this.fetchAuth(candidateUrl, username, password, controller.signal);
                    clearTimeout(timeoutId);
                    // Resposta que chegou depois do cancelamento não loga ninguém
                    if (cancelar?.aborted) break;

                    this.baseUrl = candidateUrl;
                    this.username = username;
                    this.password = password;
                    this.learnProviderOffset(data);
                    // Adicionar playlist autentica OUTRA conta por cima da
                    // atual, sem logout: os caches registrados chaveados só
                    // por id (o do EPG) ainda seriam da anterior. No boot e
                    // depois de um logout eles já estão vazios.
                    limparCacheDeCatalogo();

                    return data;
                } catch (error: unknown) {
                    clearTimeout(timeoutId);
                    lastError = error;
                    if (cancelar?.aborted) break;
                    const message = error instanceof Error ? error.message : '';
                    const name = (error as { name?: string } | null)?.name ?? '';
                    const shouldTryNext =
                        name !== 'AbortError' &&
                        (message.includes('Failed to fetch') ||
                            message.includes('NetworkError') ||
                            message.includes('Load failed') ||
                            message.includes('ERR_CONNECTION') ||
                            message.includes('HTTP 0'));

                    if (!shouldTryNext) {
                        throw error;
                    }
                } finally {
                    cancelar?.removeEventListener('abort', repassarCancelamento);
                }
            }

            if (cancelar?.aborted) throw new ErroDeLogin('cancelado', AUTENTICACAO_CANCELADA);
            throw lastError;
        } catch (error: unknown) {
            if (error instanceof ErroDeLogin) throw error;
            const message = error instanceof Error ? error.message : '';
            const name = (error as { name?: string } | null)?.name ?? '';

            if (name === 'AbortError') {
                throw new ErroDeLogin('tempo', 'Tempo esgotado. O servidor demorou muito para responder.');
            }

            // Falha de rede do navegador: cada motor escreve de um jeito
            if (message.includes('Failed to fetch') || message.includes('NetworkError') || message.includes('Load failed') || message.includes('ERR_CONNECTION')) {
                throw new ErroDeLogin('rede', 'Erro de conexão. Verifique sua internet e a URL do servidor.');
            }

            throw error;
        }
    }

    async getLiveStreams(): Promise<LiveStream[]> {
        return this.listagem<LiveStream>('get_live_streams');
    }

    async getVODStreams(): Promise<VODStream[]> {
        return this.listagem<VODStream>('get_vod_streams');
    }

    async getSeries(): Promise<Series[]> {
        return this.listagem<Series>('get_series');
    }

    /** A série na lista que já está na memória; nunca baixa nada (undefined se não há lista). */
    serieJaCarregada(seriesId: string | number): Series | undefined {
        const guardado = catalogoMemoria.get(`${this.baseUrl}|${this.username}|get_series`);
        if (!guardado || Date.now() - guardado.at >= CATALOG_TTL_MS) return undefined;
        return (guardado.data as Series[]).find(s => String(s.series_id) === String(seriesId));
    }

    async getSeriesInfo(seriesId: number): Promise<SeriesInfo> {
        return this.makeRequest<SeriesInfo>('get_series_info', { series_id: String(seriesId) });
    }

    async getVodInfo(vodId: number): Promise<{ info: VODStream; movie_data: VodMovieData }> {
        return this.makeRequest<{ info: VODStream; movie_data: VodMovieData }>('get_vod_info', { vod_id: String(vodId) });
    }

    async getLiveCategories(): Promise<Category[]> {
        return this.listagem<Category>('get_live_categories');
    }

    async getVodCategories(): Promise<Category[]> {
        return this.listagem<Category>('get_vod_categories');
    }

    async getSeriesCategories(): Promise<Category[]> {
        return this.listagem<Category>('get_series_categories');
    }

    /** EPG curto por canal (agora/a seguir). Campos title/description em base64. */
    async getShortEpg(streamId: number, limit = 6): Promise<{ epg_listings?: unknown[] }> {
        return this.makeRequest<{ epg_listings?: unknown[] }>(
            'get_short_epg',
            { stream_id: String(streamId), limit: String(limit) },
            10000
        );
    }

    /** EPG completo do canal (agenda do dia + has_archive por programa). */
    async getSimpleDataTable(streamId: number): Promise<{ epg_listings?: unknown[] }> {
        return this.makeRequest<{ epg_listings?: unknown[] }>(
            'get_simple_data_table',
            { stream_id: String(streamId) },
            15000
        );
    }

    getLiveStreamUrl(streamId: number): string {
        return `${this.baseUrl}/live/${trechoDaConta(this.username)}/${trechoDaConta(this.password)}/${streamId}.m3u8`;
    }

    /**
     * URL do painel sem action: devolve só o bloco de autenticação. É a menor
     * resposta útil do provedor — serve pra medir latência (item 59).
     */
    getAuthPingUrl(): string {
        return buildApiUrl(this.baseUrl, this.username, this.password).toString();
    }

    /** Aprende o fuso do provedor pelo par time_now/timestamp_now do auth. */
    private learnProviderOffset(data: AuthResponse): void {
        // Reset primeiro: re-login em outro provedor não pode herdar o offset velho
        this.providerOffsetMs = 0;
        try {
            const epochMs = Number(data.server_info?.timestamp_now) * 1000;
            const wallRaw = data.server_info?.time_now; // "YYYY-MM-DD HH:MM:SS" local do servidor
            if (!epochMs || !wallRaw) return;
            // Interpreta a hora de parede como UTC pra medir só a diferença
            const wallAsUtc = Date.parse(wallRaw.replace(' ', 'T') + 'Z');
            if (Number.isNaN(wallAsUtc)) return;
            this.providerOffsetMs = wallAsUtc - epochMs;
        } catch {
            this.providerOffsetMs = 0;
        }
    }

    /**
     * URL de catch-up/timeshift (reiniciar programa). start em epoch ms;
     * o Xtream espera "YYYY-MM-DD:HH-MM" no fuso do provedor.
     */
    getTimeshiftUrl(streamId: number, startEpochMs: number, durationMin: number): string {
        const local = new Date(startEpochMs + this.providerOffsetMs);
        const pad = (n: number) => String(n).padStart(2, '0');
        const start = `${local.getUTCFullYear()}-${pad(local.getUTCMonth() + 1)}-${pad(local.getUTCDate())}` +
            `:${pad(local.getUTCHours())}-${pad(local.getUTCMinutes())}`;
        return `${this.baseUrl}/timeshift/${trechoDaConta(this.username)}/${trechoDaConta(this.password)}/${durationMin}/${start}/${streamId}.m3u8`;
    }

    getVodStreamUrl(streamId: number, container: string = 'mp4'): string {
        return `${this.baseUrl}/movie/${trechoDaConta(this.username)}/${trechoDaConta(this.password)}/${streamId}.${container}`;
    }

    getSeriesStreamUrl(streamId: string | number, container: string = 'mp4'): string {
        return `${this.baseUrl}/series/${trechoDaConta(this.username)}/${trechoDaConta(this.password)}/${streamId}.${container}`;
    }

    isAuthenticated(): boolean {
        return !!(this.baseUrl && this.username && this.password);
    }

    logout(): void {
        this.baseUrl = '';
        this.username = '';
        this.password = '';
        this.providerOffsetMs = 0;
        // O catálogo em memória é da conta que acabou de sair — e junto vão os
        // caches registrados, como o da busca global, que guarda AS MESMAS
        // listas (o kidsFilter devolve o array original com o modo infantil
        // desligado) e cujo clear não era chamado em lugar nenhum do app.
        limparCacheDeCatalogo();
    }
}

export const api = new XtreamAPI();
