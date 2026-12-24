// Máquina de estados da reconexão do player. PURA: sem DOM, sem timer, sem React,
// sem Date.now() (o relógio entra no evento, em `ev.s.t`).
//
//     reduzir(estado, evento) -> { estado, efeitos }
//
// O VideoPlayer e o useReconexao só traduzem o que o <video>, o hls.js, a rede,
// a tela e as teclas dizem em EVENTOS, e executam os EFEITOS. Nenhuma decisão de
// "recarrega? toca? pausa? desiste?" mora fora deste arquivo. O desenho completo
// (tabela estado x evento, invariantes e o que cada achado de revisão exigiu)
// está em docs/RECONEXAO.md.
//
// Regras que seguram o resto:
//  1. A pessoa tem UMA intenção, `quer`, e só um evento da pessoa (ou a troca de
//     fonte) a muda. Nenhum efeito `tocar` sai com `quer = 'pausar'`.
//  2. UM timer, guardado no estado. Timer vencido com id velho é ignorado.
//  3. O contador de tentativas só volta a zero por PROVA DE SAÚDE (15 s de imagem
//     andando e, no canal, a lista de trechos diferente da que havia na falha) ou
//     por decisão da pessoa/rede/standby. Carregar, `loadedmetadata` e `playing`
//     nunca zeram.
import { MAX_RECONNECT_ATTEMPTS, reconnectDelayMs } from './playerDecisions';

export type Causa = 'network' | 'notfound' | 'forbidden' | 'media' | 'codec' | 'fatal' | 'stall';

/** Quanto tempo sem NENHUM byte (carga que não abre) conta como falha de rede. */
export const SILENCIO_MS = 25000;
/** Período do vigia de imagem. */
export const VIGIA_MS = 4000;
/** Imagem parada por este tempo = travou. */
export const STALL_MS = 12000;
/** Imagem andando por este tempo = o canal/filme está saudável. */
export const SAUDE_MS = 15000;
/** Depois de uma recusa 404/403 tolerada, outra neste prazo é definitiva. */
export const JANELA_RECUSA_MS = 60000;
/** Mesmo com byte pingando, uma carga que não abre em tanto tempo é falha. */
export const TETO_CARGA_MS = 120000;
/** Prazo para o hls.js voltar a trazer trecho depois de um religar leve. */
export const RELIGAR_MS = 5000;
/** Pausado e com a carga aberta por tanto tempo: o tropeço anterior acabou. */
export const PAUSA_ZERA_MS = 60000;
/** Arquivo com byte chegando: só é travamento se a imagem ficar parada por tanto. */
export const TETO_PARADO_MS = 60000;
/** A posição só vale para retomar acima disto. */
export const POSICAO_MINIMA = 5;

export type TipoTimer = 'silencio' | 'espera' | 'vigia' | 'religar';

export interface Estado {
    fase: 'carregando' | 'aberta' | 'esperando' | 'erro';
    srcBase: string;
    /** Ao vivo (canal). false = filme, episódio ou arquivo de programa. */
    vivo: boolean;
    // --- intenção e fonte ---
    quer: 'tocar' | 'pausar';
    fonte: 'principal' | 'replay';
    replayUrl: string | null;
    aviso: 'sem-replay' | null;
    // --- ciclo de reconexão ---
    tentativa: number;
    causa: Causa | null;
    /** A falha nasceu do timer da máquina (silêncio, vigia) ou do pipeline (hls.js, <video>)? */
    origem: 'timer' | 'pipeline' | null;
    /** Causa da tela de erro (fase 'erro'). */
    falha: Causa | 'generico' | null;
    recusaT: number | null;
    /** A recuperação silenciosa de erro de mídia já foi usada desde a última prova de saúde. */
    recuperou: boolean;
    /** O religar leve (startLoad) já foi tentado nesta carga. */
    religou: boolean;
    /** A espera atual nasceu com o vídeo aberto: a posição se relê quando ela vencer. */
    deAberta: boolean;
    /** endSN da lista de trechos na última falha (canal HLS); null = desconhecido. */
    listaNaFalha: number | null;
    // --- provas de vida ---
    /** 1 = loadedmetadata já veio; 2 = já tocou com a pessoa querendo tocar. */
    viu: { principal: 0 | 1 | 2; replay: 0 | 1 | 2 };
    byteT: number;
    /** Quando esta carga começou (teto absoluto da carga, com ou sem byte). */
    cargaT: number;
    abertaT: number | null;
    vigia: { t: number; pos: number; paradoMs: number; andandoMs: number; ticks: number } | null;
    // --- posição ---
    /** Seek pendente, aplicado no próximo `meta`. Só existe em arquivo e replay. */
    posRetomar: number | null;
    // --- ambiente ---
    tela: 'acesa' | 'apagada';
    /** Algo a refazer quando a tela acender (só verdadeiro com a tela apagada). */
    pendente: boolean;
    // --- timer ---
    timer: { tipo: TipoTimer; id: number } | null;
    proxId: number;
}

/** O que o adaptador leu no momento do evento, ANTES de qualquer efeito. */
export interface Instante {
    t: number;
    pos: number;
    paused: boolean;
    lista: number | null;
    oculta: boolean;
    /** O <video> tem erro de decodificação (MediaError 3) pendente. */
    erro: boolean;
    /** O <video> chegou ao fim. */
    fim: boolean;
}

export type Evento = { s: Instante } & (
    | { tipo: 'fonte'; vivo: boolean; autoPlay: boolean; src: string }
    | { tipo: 'meta' }
    | { tipo: 'tocando' }
    | { tipo: 'byte'; trecho?: boolean }
    | { tipo: 'falha'; causa: Causa; hls?: boolean }
    | { tipo: 'erro_generico' }
    | { tipo: 'acabou' }
    | { tipo: 'timer'; id: number }
    | { tipo: 'rede_voltou' }
    | { tipo: 'tela'; acesa: boolean }
    | { tipo: 'pessoa_toca' }
    /** A pessoa pulou para `pos` (setas, barra): vale mesmo com a recarga em andamento. */
    | { tipo: 'pessoa_pulou'; pos: number }
    | { tipo: 'pessoa_pausa'; replayUrl: string | null }
    | { tipo: 'pessoa_tenta' }
    | { tipo: 'pessoa_ao_vivo' }
);

export type Efeito =
    | { tipo: 'armar'; ms: number; id: number }
    | { tipo: 'cancelar' }
    | { tipo: 'recarregar' }
    | { tipo: 'recuperarMidia' }
    | { tipo: 'religar' }
    /** tudo = também o src do <video> (standby); senão só pausa e destrói o hls.js */
    | { tipo: 'soltar'; tudo: boolean }
    | { tipo: 'tocar' }
    | { tipo: 'pausar' }
    | { tipo: 'buscar'; pos: number }
    | { tipo: 'irAoVivo' }
    | { tipo: 'desistir'; causa: Causa; avisarPai: boolean };

export interface Resultado { estado: Estado; efeitos: Efeito[] }

export interface ParamsFonte { vivo: boolean; autoPlay: boolean; src: string; oculta?: boolean; t?: number }

/** `base` = proxId do estado anterior: os ids de timer nunca se repetem entre fontes. */
export function estadoInicial(p: ParamsFonte, base = 0): Estado {
    const t = p.t ?? 0;
    return {
        // Montado com a tela apagada: nada carrega até ela acender
        fase: p.oculta ? 'esperando' : 'carregando',
        srcBase: p.src,
        vivo: p.vivo,
        quer: p.autoPlay ? 'tocar' : 'pausar',
        fonte: 'principal',
        replayUrl: null,
        aviso: null,
        tentativa: 0,
        causa: null,
        origem: null,
        falha: null,
        recusaT: null,
        recuperou: false,
        religou: false,
        deAberta: false,
        listaNaFalha: null,
        viu: { principal: 0, replay: 0 },
        byteT: t,
        cargaT: t,
        abertaT: null,
        vigia: null,
        posRetomar: null,
        tela: p.oculta ? 'apagada' : 'acesa',
        pendente: !!p.oculta,
        timer: p.oculta ? null : { tipo: 'silencio', id: base + 1 },
        proxId: base + 2,
    };
}

// ---------------------------------------------------------------------------
// Auxiliares (todas mexem na cópia `c.e`, nunca no estado de entrada)
// ---------------------------------------------------------------------------

interface Ctx { e: Estado; fx: Efeito[]; s: Instante }

function armar(c: Ctx, tipo: TipoTimer, ms: number): void {
    const id = c.e.proxId++;
    c.e.timer = { tipo, id };
    c.fx.push({ tipo: 'armar', ms, id });
}

function semTimer(c: Ctx): void {
    if (c.e.timer) c.fx.push({ tipo: 'cancelar' });
    c.e.timer = null;
}

function zerarCiclo(e: Estado): void {
    e.tentativa = 0;
    e.causa = null;
    e.origem = null;
    e.listaNaFalha = null;
    e.recuperou = false;
}

/** Posição a retomar depois de um load(): só arquivo e replay. */
function capturar(e: Estado, s: Instante): number | null {
    if (e.vivo && e.fonte === 'principal') return null;
    // Espera nascida com o vídeo aberto: ele ainda não passou por load(), então a
    // posição viva (a pessoa pode ter pulado durante o aviso) vale mais que a da falha.
    if (e.fase === 'aberta' || (e.fase === 'esperando' && e.deAberta)) return s.pos > POSICAO_MINIMA ? s.pos : null;
    return e.posRetomar;
}

function novoVigia(c: Ctx, pos?: number): void {
    c.e.vigia = { t: c.s.t, pos: pos ?? c.s.pos, paradoMs: 0, andandoMs: 0, ticks: 0 };
}

/** A fonte (re)carrega: o pipeline recebe o endereço de novo. */
function carga(c: Ctx): void {
    const e = c.e;
    e.fase = 'carregando';
    e.byteT = c.s.t;
    e.cargaT = c.s.t;
    e.abertaT = null;
    e.vigia = null;
    e.pendente = false;
    e.religou = false;
    e.deAberta = false;
    armar(c, 'silencio', SILENCIO_MS);
    c.fx.push({ tipo: 'recarregar' });
}

function recarregarDoZero(c: Ctx): void {
    const e = c.e;
    e.posRetomar = capturar(e, c.s);
    zerarCiclo(e);
    e.falha = null;
    carga(c);
}

function voltarAoPrincipal(c: Ctx, aviso: Estado['aviso']): void {
    const e = c.e;
    e.fonte = 'principal';
    e.replayUrl = null;
    e.viu.replay = 0;
    e.posRetomar = null;
    zerarCiclo(e);
    e.falha = null;
    e.aviso = aviso;
    carga(c);
}

/** O vídeo está vivo (a espera ou a carga estava errada): adota-o. */
function adotar(c: Ctx): void {
    const e = c.e;
    const deAberta = e.deAberta;
    e.fase = 'aberta';
    e.abertaT = c.s.t;
    e.deAberta = false;
    e.religou = false;
    e.pendente = false;
    // Espera nascida com o vídeo aberto: ele nunca passou por load() e já está no
    // lugar certo; buscar a posição guardada na falha desfaria o pulo da pessoa.
    if (deAberta) e.posRetomar = null;
    const alvo = e.posRetomar;
    if (deAberta && e.vigia) { medirNoEvento(e, c.s); e.vigia = { ...e.vigia!, paradoMs: 0, ticks: 0 }; }
    else novoVigia(c, alvo ?? undefined);
    if (alvo != null) {
        c.fx.push({ tipo: 'buscar', pos: alvo });
        e.posRetomar = null;
    }
    c.fx.push({ tipo: e.quer === 'tocar' ? 'tocar' : 'pausar' });
    if (e.quer === 'tocar') armar(c, 'vigia', VIGIA_MS);
    else semTimer(c);
}

function entrarEmErro(c: Ctx, causa: Causa, avisarPai: boolean): void {
    const e = c.e;
    e.fase = 'erro';
    e.falha = causa;
    e.pendente = false;
    e.vigia = null;
    e.abertaT = null;
    semTimer(c);
    // Solta o hls.js: com a tela de erro no ar nada deve seguir pedindo trecho
    // nem lista ao provedor (a posição já está guardada em posRetomar).
    c.fx.push({ tipo: 'soltar', tudo: false });
    c.fx.push({ tipo: 'desistir', causa, avisarPai });
}

function terminar(c: Ctx, causa: Causa, esgotou: boolean): void {
    const e = c.e;
    if (e.fonte === 'replay') {
        if (!esgotou || e.viu.replay < 2) {
            voltarAoPrincipal(c, e.quer === 'pausar' ? 'sem-replay' : null);
        } else {
            entrarEmErro(c, causa, false);
        }
        return;
    }
    // Pausa da pessoa vence: a troca de variante tocaria outro canal sem ela pedir.
    entrarEmErro(c, causa, e.quer === 'tocar');
}

/** Tela apagada: nada de timer nem de carga; a volta recarrega uma vez. */
function standby(c: Ctx): void {
    const e = c.e;
    e.posRetomar = capturar(e, c.s);
    e.fase = 'esperando';
    e.pendente = true;
    e.vigia = null;
    e.abertaT = null;
    e.deAberta = false;
    semTimer(c);
    c.fx.push({ tipo: 'soltar', tudo: true });
}

/** Conta a imagem andada e parada desde a última medida. O tick e toda falha/adoção passam por aqui. */
function medir(e: Estado, s: Instante): void {
    const v = e.vigia;
    if (!v) return;
    const dt = Math.max(0, s.t - v.t);
    let parado = v.paradoMs;
    let andando = v.andandoMs;
    if (s.paused || s.fim) {
        // O play() que a TV recusou não vira laço de recarga: a pessoa destrava com OK
        parado = 0;
        andando = 0;
    } else if (Math.abs(s.pos - v.pos) > 0.1) {
        // Salto para trás (a pessoa procurando uma cena) não é imagem contínua, nem travamento
        // só conta a imagem que de fato andou: um tick com 0,2 s de imagem não vale 4 s
        andando = s.pos > v.pos ? andando + Math.min(dt, (s.pos - v.pos) * 1000) : 0;
        parado = 0;
    } else {
        // O 1º tick da carga só registra a posição: o primeiro quadro pode demorar
        if (v.ticks > 0) parado += dt;
        andando = 0;
    }
    e.vigia = { t: s.t, pos: s.pos, paradoMs: parado, andandoMs: andando, ticks: v.ticks + 1 };
}

/** Fora do tick: só mede com 1 s de intervalo, para o passo ser maior que o ruído do relógio. */
function medirNoEvento(e: Estado, s: Instante): void {
    if (e.vigia && Math.abs(s.t - e.vigia.t) >= 1000) medir(e, s);
}

/** Única porta de entrada de falha. Só é chamada com fase 'carregando' ou 'aberta'. */
function falhar(c: Ctx, causa: Causa, origem: 'timer' | 'pipeline', hls = false): void {
    const { e, s } = c;
    if (e.tela === 'apagada') { standby(c); return; }

    // Pausado há muito tempo com a carga aberta: o tropeço anterior acabou.
    if (e.quer === 'pausar' && e.fase === 'aberta' && e.abertaT != null && s.t - e.abertaT >= PAUSA_ZERA_MS) {
        zerarCiclo(e);
    }

    // Primeira falha de rede do hls.js com o vídeo aberto: o buffer ainda segura
    // a imagem e uma oscilação curta se resolve religando a carga, sem recarga.
    // (não com a imagem já parada há STALL_MS: aí a falha conta, senão o laço religar/trecho não tem fim)
    // O religar troca o timer do vigia pelo dele: sem medir aqui, falhas seguidas nunca o deixariam olhar
    if (e.fase === 'aberta' && e.vigia) {
        medirNoEvento(e, s);
        if (saudavel(e, s)) zerarCiclo(e);
    }
    const imagemParada = !!e.vigia && e.vigia.paradoMs >= STALL_MS;
    if (causa === 'network' && hls && !e.religou && !imagemParada) {
        e.religou = true;
        armar(c, 'religar', RELIGAR_MS);
        c.fx.push({ tipo: 'religar' });
        return;
    }

    // A posição, antes de qualquer desistência (o OK da tela de erro reabre onde parou)
    e.posRetomar = capturar(e, s);
    e.deAberta = e.fase === 'aberta';

    if (causa === 'codec') { terminar(c, 'codec', false); return; }

    if (causa === 'notfound' || causa === 'forbidden') {
        const tolera = e.fonte === 'principal' && e.viu.principal === 2
            && (e.recusaT == null || s.t - e.recusaT >= JANELA_RECUSA_MS);
        if (!tolera) { terminar(c, causa, false); return; }
        // Canal que já tocava: uma recarga completa pelo endereço original antes de desistir
        e.recusaT = s.t;
        causa = 'network';
    } else if (causa === 'media' && !e.recuperou) {
        // Tropeço passageiro: recupera em silêncio, sem contar tentativa.
        e.recuperou = true;
        e.listaNaFalha = s.lista ?? e.listaNaFalha;
        e.fase = 'carregando';
        e.byteT = s.t;
        e.cargaT = s.t;
        e.abertaT = null;
        e.vigia = null;
        e.religou = false;
        armar(c, 'silencio', SILENCIO_MS);
        c.fx.push({ tipo: 'recuperarMidia' });
        return;
    }

    const n = e.tentativa + 1;
    if (n > MAX_RECONNECT_ATTEMPTS) { terminar(c, causa, true); return; }
    e.tentativa = n;
    e.causa = causa;
    e.origem = origem;
    e.fase = 'esperando';
    // Falha antes do manifesto abrir (lista null) não apaga a que já se conhecia
    e.listaNaFalha = s.lista ?? e.listaNaFalha;
    // A espera nascida com o vídeo aberto guarda o vigia: a imagem já andada não se perde
    if (!e.deAberta) e.vigia = null;
    e.abertaT = null;
    e.religou = false;
    e.pendente = false;
    armar(c, 'espera', reconnectDelayMs(n));
}

/** Prova de saúde: imagem andando por 15 s e, no canal, a lista de trechos andou. */
function saudavel(e: Estado, s: Instante): boolean {
    if (!e.vigia || e.vigia.andandoMs < SAUDE_MS) return false;
    if (e.vivo && e.fonte === 'principal' && e.listaNaFalha != null && s.lista != null) {
        return s.lista !== e.listaNaFalha;
    }
    return true;
}

function tick(c: Ctx): void {
    const { e, s } = c;
    const v = e.vigia;
    if (!v) { armar(c, 'vigia', VIGIA_MS); return; }
    // Erro de decodificação com o vídeo já pausado pelo navegador: o hls.js só o
    // percebe ao anexar o próximo trecho, que não vem com o buffer cheio.
    if (s.erro) { falhar(c, 'media', 'timer'); return; }
    medir(e, s);
    const parado = e.vigia!.paradoMs;

    const canalAoVivo = e.vivo && e.fonte === 'principal';
    // Arquivo e replay com byte chegando (conexão lenta, não travada) ganham prazo
    const semVida = canalAoVivo || s.t - e.byteT >= STALL_MS || parado >= TETO_PARADO_MS;
    if (parado >= STALL_MS && semVida) { falhar(c, 'stall', 'timer'); return; }

    if (saudavel(e, s)) zerarCiclo(e);
    armar(c, 'vigia', VIGIA_MS);
}

// ---------------------------------------------------------------------------
// reduzir
// ---------------------------------------------------------------------------

export function reduzir(antes: Estado, ev: Evento): Resultado {
    const s = ev.s;
    const nada: Resultado = { estado: antes, efeitos: [] };

    if (ev.tipo === 'fonte') {
        const estado = estadoInicial(
            { vivo: ev.vivo, autoPlay: ev.autoPlay, src: ev.src, oculta: s.oculta, t: s.t }, antes.proxId
        );
        return { estado, efeitos: estado.timer ? [{ tipo: 'armar', ms: SILENCIO_MS, id: estado.timer.id }] : [] };
    }
    if (ev.tipo === 'timer' && (!antes.timer || antes.timer.id !== ev.id)) return nada;

    const c: Ctx = { e: { ...antes, viu: { ...antes.viu } }, fx: [], s };
    const e = c.e;
    const fase = e.fase;

    switch (ev.tipo) {
        case 'meta': {
            if (fase === 'carregando') {
                e.fase = 'aberta';
                if (e.viu[e.fonte] < 1) e.viu[e.fonte] = 1;
                e.abertaT = s.t;
                e.byteT = s.t;
                e.religou = false;
                const alvo = e.posRetomar;
                novoVigia(c, alvo ?? undefined);
                if (alvo != null) {
                    c.fx.push({ tipo: 'buscar', pos: alvo });
                    e.posRetomar = null;
                }
                c.fx.push({ tipo: e.quer === 'tocar' ? 'tocar' : 'pausar' });
                if (e.quer === 'tocar') armar(c, 'vigia', VIGIA_MS);
                else semTimer(c);
            } else if (fase === 'aberta') {
                // Segundo loadedmetadata (religação do MSE): sem seek, reaplica a intenção
                c.fx.push({ tipo: e.quer === 'tocar' ? 'tocar' : 'pausar' });
            } else if (fase === 'esperando') {
                // Servidor lento respondeu durante a espera: a carga que a silêncio deu por
                // perdida estava viva. Só vale se a falha foi do nosso timer (o pipeline
                // do hls.js depois de um fatal está parado e só a recarga o conserta).
                if (e.causa === 'network' && e.origem === 'timer' && !e.pendente) adotar(c);
                else return nada;
            } else return nada;
            break;
        }

        case 'tocando': {
            if (fase === 'carregando') {
                if (e.quer === 'pausar') { c.fx.push({ tipo: 'pausar' }); break; }
                e.fase = 'aberta'; // o loadedmetadata pode ter sido perdido
                e.viu[e.fonte] = 2;
                e.abertaT = s.t;
                e.religou = false;
                const alvo = e.posRetomar;
                novoVigia(c, alvo ?? undefined);
                if (alvo != null) {
                    c.fx.push({ tipo: 'buscar', pos: alvo });
                    e.posRetomar = null;
                }
                armar(c, 'vigia', VIGIA_MS);
            } else if (fase === 'aberta') {
                if (e.quer === 'pausar') c.fx.push({ tipo: 'pausar' });
                else if (e.viu[e.fonte] < 2) e.viu[e.fonte] = 2;
                else return nada;
            } else if (fase === 'esperando') {
                if (e.quer === 'pausar') { c.fx.push({ tipo: 'pausar' }); break; }
                if (e.causa !== 'media' && e.origem === 'timer' && !e.pendente) {
                    e.viu[e.fonte] = 2;
                    adotar(c); // voltou a tocar durante a espera: não recarrega por cima
                } else return nada;
            } else {
                c.fx.push({ tipo: 'pausar' }); // erro: mantém a imagem parada sob a tela de erro
            }
            break;
        }

        case 'byte': {
            if (fase === 'carregando') {
                e.byteT = s.t;
                // `religou` fica: UM religar leve por carga (quem o zera é o vídeo abrir
                // ou a carga seguinte), senão recusa e trecho alternados nunca contavam falha
                if (ev.trecho && e.timer?.tipo === 'religar') armar(c, 'silencio', SILENCIO_MS);
            }
            else if (fase === 'aberta') {
                e.byteT = s.t;
                if (ev.trecho && e.religou) {
                    // O religar leve funcionou: volta ao normal sem contar tentativa
                    e.religou = false;
                    if (e.quer === 'tocar') armar(c, 'vigia', VIGIA_MS);
                    else semTimer(c);
                }
            } else if (fase === 'esperando' && ev.trecho && e.deAberta && e.origem === 'timer'
                && e.causa === 'network' && !e.pendente) {
                // Trecho lento que chegou depois do prazo, com a imagem ainda andando:
                // a carga estava viva, não se recarrega por cima dela
                adotar(c);
            } else return nada;
            break;
        }

        case 'falha': {
            if (fase === 'carregando' || fase === 'aberta') falhar(c, ev.causa, 'pipeline', !!ev.hls);
            else return nada;
            break;
        }

        case 'erro_generico': {
            if (fase !== 'carregando' && fase !== 'aberta') return nada;
            e.posRetomar = capturar(e, s);
            e.fase = 'erro';
            e.falha = 'generico';
            e.vigia = null;
            e.abertaT = null;
            semTimer(c);
            c.fx.push({ tipo: 'pausar' });
            break;
        }

        case 'acabou': {
            if (fase !== 'aberta' || e.tela === 'apagada') return nada;
            if (e.fonte === 'replay') voltarAoPrincipal(c, null);
            else if (e.vivo && e.quer === 'tocar') falhar(c, 'stall', 'timer'); // o provedor encerrou o canal
            else return nada;
            break;
        }

        case 'timer': {
            if (e.timer?.tipo === 'religar') falhar(c, 'network', 'timer');
            else if (fase === 'carregando') {
                // Relógio da TV corrigido para trás: traz os marcos para o relógio novo antes da conta
                e.byteT = Math.min(e.byteT, s.t);
                e.cargaT = Math.min(e.cargaT, s.t);
                const restante = SILENCIO_MS - (s.t - e.byteT);
                // Chegou byte no meio: o prazo recomeça. Mas byte pingando não vale para sempre
                if (restante > 0 && s.t - e.cargaT < TETO_CARGA_MS) armar(c, 'silencio', restante);
                else falhar(c, 'network', 'timer');
            } else if (fase === 'aberta') {
                tick(c);
            } else if (fase === 'esperando') {
                // O vídeo ainda não passou por load(): a pessoa pode ter pulado na espera
                e.posRetomar = capturar(e, s);
                carga(c);
            } else return nada;
            break;
        }

        case 'rede_voltou': {
            if (fase === 'aberta') return nada;
            if (fase === 'carregando' && e.tentativa === 0) return nada;
            if (e.tela === 'apagada') {
                if (e.pendente) return nada;
                e.pendente = true;
            } else recarregarDoZero(c);
            break;
        }

        case 'tela': {
            if (!ev.acesa) {
                if (e.tela === 'apagada') return nada;
                e.tela = 'apagada';
                if (fase === 'carregando' || fase === 'esperando') standby(c);
                else if (fase === 'aberta' && e.quer === 'tocar' && !s.fim) standby(c);
                else {
                    // Pausado (ou terminado): não segura conexão e destruir o pipeline o
                    // deixaria morto na volta rápida. Só o timer não corre com a tela apagada.
                    semTimer(c);
                    e.religou = false;
                }
            } else {
                if (e.tela === 'acesa') return nada;
                e.tela = 'acesa';
                if (e.pendente) recarregarDoZero(c);
                else if (fase === 'aberta' && e.quer === 'tocar' && !e.timer) {
                    novoVigia(c);
                    armar(c, 'vigia', VIGIA_MS);
                }
            }
            break;
        }

        case 'pessoa_toca': {
            if (fase === 'erro') {
                e.quer = 'tocar';
                e.aviso = null;
                recarregarDoZero(c);
            } else if (fase === 'aberta') {
                e.quer = 'tocar';
                e.aviso = null;
                novoVigia(c);
                armar(c, 'vigia', VIGIA_MS);
                c.fx.push({ tipo: 'tocar' });
            } else {
                e.quer = 'tocar';
                e.aviso = null;
            }
            break;
        }

        case 'pessoa_pulou': {
            // Só arquivo e replay têm posição a retomar; com o vídeo ainda aberto a posição
            // viva é lida na saída da espera (capturar)
            if (e.vivo && e.fonte === 'principal') return nada;
            if (fase === 'carregando' || fase === 'erro' || (fase === 'esperando' && !e.deAberta)) {
                e.posRetomar = ev.pos > POSICAO_MINIMA ? ev.pos : null;
            } else return nada;
            break;
        }

        case 'pessoa_pausa': {
            if (fase === 'erro') return nada;
            if (e.vivo && e.fonte === 'principal' && ev.replayUrl) {
                // Pausar ao vivo com arquivo entra no replay: ele carrega e fica parado
                e.quer = 'pausar';
                e.fonte = 'replay';
                e.replayUrl = ev.replayUrl;
                e.viu.replay = 0;
                e.aviso = null;
                zerarCiclo(e);
                e.falha = null;
                e.posRetomar = null;
                carga(c);
            } else {
                e.quer = 'pausar';
                c.fx.push({ tipo: 'pausar' });
                if (fase === 'aberta' && e.timer?.tipo === 'vigia') semTimer(c);
            }
            break;
        }

        case 'pessoa_tenta': {
            if (fase !== 'erro') return nada;
            e.quer = 'tocar';
            e.aviso = null;
            recarregarDoZero(c);
            break;
        }

        case 'pessoa_ao_vivo': {
            if (fase === 'erro') return nada;
            e.quer = 'tocar';
            e.aviso = null;
            if (e.fonte === 'replay') voltarAoPrincipal(c, null); // descarta tudo do replay
            else if (fase === 'aberta') {
                novoVigia(c);
                armar(c, 'vigia', VIGIA_MS);
                c.fx.push({ tipo: 'irAoVivo' }, { tipo: 'tocar' });
            }
            break;
        }
    }

    // armar/cancelar sempre primeiro; um `cancelar` junto de um `armar` é redundante
    const armou = c.fx.find(f => f.tipo === 'armar');
    const resto = c.fx.filter(f => f.tipo !== 'armar' && !(armou && f.tipo === 'cancelar'));
    const cancela = resto.filter(f => f.tipo === 'cancelar');
    const demais = resto.filter(f => f.tipo !== 'cancelar');
    return { estado: e, efeitos: [...(armou ? [armou] : []), ...cancela, ...demais] };
}

/** Primeira carga da fonte, sem falha nenhuma: aqui o OK repetido não vira pausa. */
export const primeiraCarga = (e: Estado): boolean =>
    e.fase === 'carregando' && e.fonte === 'principal' && e.tentativa === 0
    && (e.viu.principal === 0 || !e.recuperou);

/** O que a tela mostra, sem que ela precise entender a máquina. */
export interface Vista {
    /** Tentativa a anunciar ("Reconectando… n/4"); 0 = nenhum aviso. */
    reconectando: number;
    falha: Estado['falha'];
    aviso: Estado['aviso'];
    fonte: Estado['fonte'];
    replayUrl: string | null;
    /** Fase em que o botão de play/pause deve seguir a intenção, não o <video>. */
    pelaIntencao: boolean;
    /** Fonte nova com a tela apagada: nada deve carregar até ela acender. */
    parada: boolean;
    quer: Estado['quer'];
    srcBase: string;
}

export function viewDe(e: Estado): Vista {
    const espera = e.fase === 'carregando' || e.fase === 'esperando';
    return {
        reconectando: espera && e.tentativa > 0 && e.tela === 'acesa' ? e.tentativa : 0,
        falha: e.falha,
        aviso: e.aviso,
        fonte: e.fonte,
        replayUrl: e.replayUrl,
        pelaIntencao: espera && !primeiraCarga(e),
        parada: e.tela === 'apagada' && e.pendente,
        quer: e.quer,
        srcBase: e.srcBase,
    };
}

export const mesmaVista = (a: Vista, b: Vista): boolean =>
    a.reconectando === b.reconectando && a.falha === b.falha && a.aviso === b.aviso && a.fonte === b.fonte
    && a.replayUrl === b.replayUrl && a.pelaIntencao === b.pelaIntencao && a.parada === b.parada && a.quer === b.quer && a.srcBase === b.srcBase;
