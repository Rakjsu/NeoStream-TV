// Grade de programação multi-canal (backlog item 1) — o guia clássico:
// canais nas linhas, tempo nas colunas.
//
// Duas decisões que definem o componente:
//
// 1. **EPG preguiçoso por linha visível.** Uma lista de canais Xtream tem
//    centenas de entradas e o `get_simple_data_table` é UMA requisição por
//    canal. Buscar tudo travaria a TV por minutos e derrubaria o painel do
//    provedor. Aqui só as linhas na tela (mais uma margem pequena, pra rolagem
//    não piscar) são buscadas, e o resultado fica em cache no epgService.
//
// 2. **A janela de tempo anda, a lista de canais rola.** São dois eixos
//    independentes num controle que só tem quatro setas: ←→ caminham pelos
//    programas da linha e empurram a janela quando chegam na borda; ↑↓ trocam
//    de canal mantendo o horário. É o que o usuário de TV já espera.

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { epgService, type EpgProgram } from '../services/epgService';
import {
    programasNaJanela, faixaDoPrograma, noAr, alinharJanela, indiceNoInstante,
    instanteNaJanela, moverJanela as moverJanelaPura, podarPorAlcance,
} from '../services/epgGridLayout';
import { useTVNavigation } from '../hooks/useTVNavigation';
import { useFocusZone } from '../contexts/FocusContext';
import { useTranslation } from '../hooks/useTranslation';
import { getLocale } from '../i18n';
import { dentroDoArquivo, diasDeArquivo, avisoArquivoExpirado, diasAtrasDaGrade } from '../services/janelaDeArquivo';
import type { LiveStream } from '../types';
import './EpgGrid.css';

/** Linhas de canal visíveis ao mesmo tempo. */
const LINHAS_VISIVEIS = 7;
/** Margem de linhas buscadas além das visíveis (rolar não deve piscar). */
const MARGEM_LINHAS = 3;
/** Largura da janela de tempo. */
const JANELA_MS = 150 * 60 * 1000; // 2h30
/** Passo do deslocamento da janela. */
const PASSO_MS = 30 * 60 * 1000;
/** Quantas requisições de EPG em paralelo. Painel Xtream não gosta de mais. */
const PARALELAS = 3;
/** Faixa parada por este tempo antes de buscar: segurar a seta não pede o caminho todo. */
const PAUSA_ANTES_DE_BUSCAR_MS = 200;
/** Quanto tempo o canal que falhou espera antes de a faixa pedi-lo sozinha de novo. */
const ESPERA_APOS_FALHA_MS = 30_000;
const GRACA_APOS_TENTATIVA_MS = 700;

function relogio(ms: number): string {
    const d = new Date(ms);
    return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
}

const alinhar = (ms: number) => alinharJanela(ms, PASSO_MS);

// Um formatador por idioma: montar Intl a cada render pesa numa TV fraca.
const formatadoresDeDia = new Map<string, Intl.DateTimeFormat>();
function diaDaSemanaEData(ms: number): string {
    const locale = getLocale();
    let formatador = formatadoresDeDia.get(locale);
    if (!formatador) {
        formatador = new Intl.DateTimeFormat(locale, { weekday: 'short', day: '2-digit', month: '2-digit' });
        formatadoresDeDia.set(locale, formatador);
    }
    return formatador.format(ms);
}

interface EpgGridProps {
    channels: LiveStream[];
    onClose: () => void;
    onPlay: (channel: LiveStream) => void;
    /** Tocar do arquivo (a página monta a URL de timeshift) */
    onPlayArchive: (channel: LiveStream, programs: EpgProgram[], index: number) => void;
    /** Liga/desliga lembrete; devolve se ficou ativo */
    onToggleReminder: (channel: LiveStream, program: EpgProgram) => boolean;
    isReminded: (channel: LiveStream, program: EpgProgram) => boolean;
    /** Canal que começa em foco (o que estava selecionado na página) */
    initialChannelId?: number;
}

// Função fora do componente: Date.now() direto no render viola react-hooks/purity
const naGraca = (fim = 0) => Date.now() - fim < GRACA_APOS_TENTATIVA_MS;

/** Atualizador de Set que tira o canal (devolve o mesmo Set se ele não está). */
const sem = (id: number) => (prev: Set<number>) => {
    if (!prev.has(id)) return prev;
    const proximo = new Set(prev);
    proximo.delete(id);
    return proximo;
};

export function EpgGrid({
    channels, onClose, onPlay, onPlayArchive, onToggleReminder, isReminded, initialChannelId,
}: EpgGridProps) {
    const { focusZone } = useFocusZone();
    const { t } = useTranslation();
    // Date.now() no render viola react-hooks/purity — congelado em state e
    // atualizado por tick (a linha do AGORA precisa andar sozinha)
    const [nowMs, setNowMs] = useState(() => Date.now());
    const [janelaInicio, setJanelaInicio] = useState(() => alinhar(Date.now()));
    const [linha, setLinha] = useState(() => {
        const i = channels.findIndex(c => c.stream_id === initialChannelId);
        return i >= 0 ? i : 0;
    });
    // O foco é ancorado num INSTANTE, não num índice de coluna. Índice se
    // perde: o EPG chega linha a linha, e descer de canal antes de a linha
    // carregar deixaria a lista vazia e o índice cairia pra 0 — a posição no
    // tempo evaporava a cada canal. Com o instante, descer mantém o horário e
    // o programa certo acende sozinho quando o EPG daquela linha chega.
    const [instanteFoco, setInstanteFoco] = useState(() => Date.now());
    const [epgPorCanal, setEpgPorCanal] = useState<Map<number, EpgProgram[]>>(new Map());
    const [carregando, setCarregando] = useState<Set<number>>(new Set());
    // Falha de rede ≠ canal sem EPG: o que falhou NÃO entra no epgPorCanal
    // nem no buscadosRef, a linha diz que falhou e o OK nela pede de novo
    const [falhou, setFalhou] = useState<Set<number>>(new Set());
    // Falhou DE NOVO depois de o OK pedir outra tentativa: aí o OK assiste
    const [desistiu, setDesistiu] = useState<Set<number>>(new Set());
    const [tentativa, setTentativa] = useState(0);
    const [aviso, setAviso] = useState('');
    // Ligar/desligar lembrete não muda nenhum state próprio: este contador é o
    // que faz o ⏰ aparecer no bloco
    const [lembreteTick, setLembreteTick] = useState(0);
    void lembreteTick;

    const janelaFim = janelaInicio + JANELA_MS;
    // Quanto a janela anda pra trás: o maior arquivo que os canais declaram
    // (T056). Fixo em 1 dia, o canal que guarda 3 tinha 2 dias inalcançáveis.
    const diasAtras = useMemo(() => diasAtrasDaGrade(channels), [channels]);
    const buscadosRef = useRef<Set<number>>(new Set());
    // Quando cada canal falhou: a faixa que anda não pede de novo, na hora, o
    // que acabou de falhar (painel fora = rajada de pedidos a cada seta, e os
    // falhos de cima passavam na frente das linhas novas)
    const falhasRef = useRef<Map<number, number>>(new Map());
    // Canais cuja nova tentativa foi pedida pelo OK: Infinity enquanto a
    // tentativa está em voo, depois a hora em que ela terminou (o toque duplo
    // ou a tecla segurada ainda chegam por um instante e abririam o canal)
    const manualRef = useRef<Map<number, number>>(new Map());
    // Limite de pedidos ao provedor do GUIA INTEIRO, não de cada rodada da
    // faixa: cada seta cancela a rodada anterior mas o pedido que já saiu
    // continua no ar, e a rodada nova abria mais 3 por cima.
    const vagasRef = useRef(0);
    const filaDeVagasRef = useRef<Array<() => void>>([]);
    const emVooRef = useRef<Set<number>>(new Set());
    // Faixa da rodada anterior: a abertura (e a troca da lista) busca já, só a
    // faixa que ANDA espera a seta parar
    const faixaAnteriorRef = useRef<{ linha: number; canais: LiveStream[] } | null>(null);
    // Logo que não carregou (URL morta é rotina em lista Xtream): cai no 📺
    const [logosQuebrados, setLogosQuebrados] = useState<Set<number>>(new Set());

    useEffect(() => {
        const timer = setInterval(() => setNowMs(Date.now()), 30_000);
        return () => clearInterval(timer);
    }, []);

    // A faixa visível é DERIVADA da linha focada (nada de state nem effect:
    // setState dentro de effect é proibido pelo lint do projeto). A linha
    // focada fica no meio, que é o que dá contexto de cima e de baixo.
    const primeiraLinha = Math.max(
        0,
        Math.min(
            Math.max(0, channels.length - LINHAS_VISIVEIS),
            linha - Math.floor(LINHAS_VISIVEIS / 2)
        )
    );

    // ---- EPG preguiçoso: só o que está (quase) na tela ----
    useEffect(() => {
        const inicio = Math.max(0, primeiraLinha - MARGEM_LINHAS);
        const fim = Math.min(channels.length, primeiraLinha + LINHAS_VISIVEIS + MARGEM_LINHAS);
        const naFaixa = channels
            .slice(inicio, fim)
            .filter(canal => !buscadosRef.current.has(canal.stream_id));
        const agora = Date.now();
        // Canal novo primeiro; quem falhou só volta depois da espera e no FIM
        // da fila, senão ocupa as vagas e as linhas novas ficam em "Carregando…"
        const falhouEm = (canal: LiveStream) => falhasRef.current.get(canal.stream_id);
        const pendentes = [
            ...naFaixa.filter(canal => falhouEm(canal) === undefined),
            ...naFaixa.filter(canal => agora - (falhouEm(canal) ?? agora) >= ESPERA_APOS_FALHA_MS),
        ];
        if (pendentes.length === 0) return;

        let cancelado = false;
        let iniciada = false;
        const terminouManual = (id: number) => {
            if (manualRef.current.get(id) !== Infinity) return false;
            manualRef.current.set(id, Date.now());
            return true;
        };

        // A vaga passa direto pro próximo da fila, sem nunca abrir a 4ª
        const liberarVaga = () => {
            const proximo = filaDeVagasRef.current.shift();
            if (proximo) proximo();
            else vagasRef.current--;
        };
        const disparar = async (id: number): Promise<EpgProgram[]> => {
            emVooRef.current.add(id);
            try {
                return await epgService.getDayEpg(id);
            } finally {
                emVooRef.current.delete(id);
                liberarVaga();
            }
        };
        // Canal já no ar (de uma faixa anterior) pega carona na mesma promessa
        // do serviço e não gasta vaga. Com vaga livre o pedido sai na hora
        // (síncrono), sem esperar um turno.
        const pedirAgenda = async (canal: LiveStream): Promise<EpgProgram[] | null> => {
            const id = canal.stream_id;
            if (emVooRef.current.has(id)) return epgService.getDayEpg(id);
            if (vagasRef.current < PARALELAS) {
                vagasRef.current++;
                return disparar(id);
            }
            await new Promise<void>(resolve => filaDeVagasRef.current.push(resolve));
            if (cancelado) {
                liberarVaga();
                return null;
            }
            return disparar(id);
        };

        // Fila com concorrência limitada: disparar 10 requisições de uma vez
        // faz painel Xtream devolver 521 e a grade nasce vazia
        const fila = [...pendentes];
        const trabalhador = async () => {
            while (fila.length > 0 && !cancelado) {
                const canal = fila.shift();
                if (!canal) return;
                let programas: EpgProgram[] | null;
                try {
                    programas = await pedirAgenda(canal);
                } catch {
                    if (cancelado) return;
                    // Fica FORA do buscadosRef: a próxima rodada (faixa que
                    // anda ou OK na linha) pede de novo
                    falhasRef.current.set(canal.stream_id, Date.now());
                    if (terminouManual(canal.stream_id)) {
                        setDesistiu(prev => new Set(prev).add(canal.stream_id));
                    }
                    setFalhou(prev => new Set(prev).add(canal.stream_id));
                    setCarregando(sem(canal.stream_id));
                    continue;
                }
                if (cancelado || !programas) return;
                falhasRef.current.delete(canal.stream_id);
                terminouManual(canal.stream_id);
                setDesistiu(sem(canal.stream_id));
                setFalhou(sem(canal.stream_id));
                // "Buscado" = ENTREGUE. Marcar no pedido deixava a fila
                // cancelada (a faixa andou, o StrictMode remontou) marcada
                // como buscada sem nunca ter chegado: a linha ficava em
                // "Carregando…" pra sempre. Junto do setEpgPorCanal, todo
                // canal no mapa está aqui — e o podarPorAlcance tira dos dois.
                buscadosRef.current.add(canal.stream_id);
                setEpgPorCanal(prev => podarPorAlcance(
                    new Map(prev).set(canal.stream_id, programas),
                    channels, inicio, fim, buscadosRef.current
                ));
                setCarregando(sem(canal.stream_id));
            }
        };

        const iniciar = () => {
            iniciada = true;
            setCarregando(prev => {
                const proximo = new Set(prev);
                pendentes.forEach(canal => proximo.add(canal.stream_id));
                return proximo;
            });
            void Promise.all(Array.from({ length: PARALELAS }, trabalhador));
        };

        const anterior = faixaAnteriorRef.current;
        faixaAnteriorRef.current = { linha: primeiraLinha, canais: channels };
        const faixaAndou = anterior !== null && anterior.canais === channels && anterior.linha !== primeiraLinha;
        const espera = faixaAndou ? setTimeout(iniciar, PAUSA_ANTES_DE_BUSCAR_MS) : undefined;
        if (!faixaAndou) iniciar();

        return () => {
            cancelado = true;
            clearTimeout(espera);
            // O que não chegou sai do `carregando`: a próxima rodada pede de
            // novo o que continuar na faixa (o getDayEpg tem cache de 10 min)
            if (!iniciada) return;
            setCarregando(prev => {
                const proximo = new Set(prev);
                pendentes.forEach(canal => proximo.delete(canal.stream_id));
                return proximo;
            });
        };
    }, [primeiraLinha, channels, tentativa]);

    const canalAtual = channels[linha];
    const programasDoCanal = canalAtual ? epgPorCanal.get(canalAtual.stream_id) : undefined;

    /** Programas que aparecem na janela atual, na ordem do relógio. */
    const naJanela = useCallback((streamId: number): EpgProgram[] => {
        const todos = epgPorCanal.get(streamId);
        if (!todos) return [];
        return programasNaJanela(todos, janelaInicio, janelaFim);
    }, [epgPorCanal, janelaInicio, janelaFim]);

    const visiveisDaLinha = canalAtual ? naJanela(canalAtual.stream_id) : [];
    const colunaFocada = indiceNoInstante(visiveisDaLinha, instanteFoco);
    const focado: EpgProgram | undefined =
        colunaFocada >= 0 ? visiveisDaLinha[colunaFocada] : undefined;

    /**
     * Anda com a janela E com o foco juntos: separá-los tira o foco da tela.
     * A conta fica FORA do updater — updater de setState tem que ser puro, e
     * disparar outro setState lá dentro roda duas vezes em modo estrito.
     */
    const moverJanela = useCallback((passos: number) => {
        const proxima = moverJanelaPura(janelaInicio, passos, PASSO_MS, nowMs, diasAtras);
        const andou = proxima - janelaInicio;
        if (andou === 0) return; // já está no limite
        setJanelaInicio(proxima);
        setInstanteFoco(atual => instanteNaJanela(atual + andou, proxima, JANELA_MS));
    }, [janelaInicio, nowMs, diasAtras]);

    const navegar = (direcao: 'up' | 'down' | 'left' | 'right') => {
        setAviso('');
        if (direcao === 'up') {
            setLinha(prev => Math.max(0, prev - 1));
            return;
        }
        if (direcao === 'down') {
            setLinha(prev => Math.min(channels.length - 1, prev + 1));
            return;
        }
        if (direcao === 'right') {
            const proximo = visiveisDaLinha[colunaFocada + 1];
            // Cai no INÍCIO do próximo programa; na borda (ou sem EPG) é a
            // janela que anda, levando o foco junto
            if (proximo) setInstanteFoco(proximo.start);
            else moverJanela(1);
            return;
        }
        const anterior = colunaFocada > 0 ? visiveisDaLinha[colunaFocada - 1] : undefined;
        if (anterior) setInstanteFoco(anterior.start);
        else moverJanela(-1);
    };

    // CH+/CH−: uma tela inteira de canais por toque (com ↑↓ eram 180 toques
    // até o canal 180). Mantém o horário focado, como o ↑↓.
    const paginar = (direcao: 'up' | 'down') => {
        setAviso('');
        const passo = direcao === 'up' ? -LINHAS_VISIVEIS : LINHAS_VISIVEIS;
        setLinha(prev => Math.max(0, Math.min(channels.length - 1, prev + passo)));
    };

    const confirmar = () => {
        if (!canalAtual) return;
        if (naGraca(manualRef.current.get(canalAtual.stream_id))) return;
        if (!focado) {
            // Linha que FALHOU (rede): OK tenta de novo — 🔵 continua
            // assistindo direto. A tentativa pedida pelo OK em voo engole o OK
            // (tecla segurada não pode abrir o canal sem a pessoa pedir); a
            // automática (faixa, 30 s depois) não: a linha só diz "Carregando…"
            // e o OK assiste, como nas vizinhas. Se a nova tentativa também
            // falhou, o provedor não responde: OK assiste.
            const id = canalAtual.stream_id;
            if (falhou.has(id) && !desistiu.has(id)) {
                if (!carregando.has(id)) {
                    falhasRef.current.delete(id);
                    manualRef.current.set(id, Infinity);
                    setTentativa(n => n + 1);
                    return;
                }
            }
            // Linha sem EPG: OK ainda assim assiste ao canal — é o que a
            // pessoa queria de qualquer jeito
            onPlay(canalAtual);
            return;
        }
        if (noAr(focado, nowMs)) {
            onPlay(canalAtual);
            return;
        }
        if (focado.end <= nowMs) {
            const temArquivo = Number(canalAtual.tv_archive) > 0 && focado.hasArchive !== false;
            if (!temArquivo) {
                setAviso(t('epg_no_archive'));
                return;
            }
            // Mais velho que a janela do provedor: a URL de timeshift já não
            // existe — explica em vez de deixar o player dar erro genérico
            if (!dentroDoArquivo(focado, canalAtual, nowMs)) {
                setAviso(avisoArquivoExpirado(diasDeArquivo(canalAtual)));
                return;
            }
            const todos = programasDoCanal || [];
            const index = todos.findIndex(p => p.start === focado.start);
            if (index >= 0) onPlayArchive(canalAtual, todos, index);
            return;
        }
        // Futuro: lembrete
        const existia = isReminded(canalAtual, focado);
        const ativo = onToggleReminder(canalAtual, focado);
        setLembreteTick(n => n + 1);
        // Sem lembrete antes nem depois: não coube na memória, não "removeu"
        if (!ativo && !existia) setAviso(t('aovivo_memoria_cheia_ponto'));
        else setAviso(ativo ? t('epg_reminder_on') : t('epg_reminder_off'));
    };

    useTVNavigation({
        onNavigate: navegar,
        onPage: paginar,
        onEnter: confirmar,
        onBack: onClose,
        // O aviso de lembrete assume a zona 'overlay': o OK dele não pode criar
        // lembrete nem assistir, por baixo, no programa focado do guia
        enabled: focusZone === 'content',
        onAction: (acao) => {
            if (acao === 'guide') onClose();              // GUIA abre e fecha o guia
            else if (acao === 'red') moverJanela(-2);     // 🔴 −1 h
            else if (acao === 'green') moverJanela(2);    // 🟢 +1 h
            else if (acao === 'yellow') {                 // 🟡 volta pro agora
                setJanelaInicio(alinhar(nowMs));
                setInstanteFoco(nowMs);
                setAviso('');
            } else if (acao === 'blue' && canalAtual) {   // 🔵 assiste já
                onPlay(canalAtual);
            }
        },
    });

    // Régua: uma marca a cada 30 min
    const marcas: number[] = [];
    for (let marca = janelaInicio; marca < janelaFim; marca += PASSO_MS) marcas.push(marca);

    const pct = (ms: number) => ((ms - janelaInicio) / JANELA_MS) * 100;
    const agoraPct = pct(nowMs);
    const linhasVisiveis = channels.slice(primeiraLinha, primeiraLinha + LINHAS_VISIVEIS);

    const rotuloDia = new Date(janelaInicio).toDateString() === new Date(nowMs).toDateString()
        ? t('epg_today')
        : diaDaSemanaEData(janelaInicio);

    return (
        <div className="epgrid-overlay">
            <div className="epgrid-panel">
                <div className="epgrid-header">
                    <h2 className="epgrid-title">{t('epg_title')}</h2>
                    <span className="epgrid-day">{rotuloDia}</span>
                </div>

                {/* Régua de horas */}
                <div className="epgrid-ruler">
                    <div className="epgrid-ruler-gutter" />
                    <div className="epgrid-ruler-track">
                        {marcas.map(marca => (
                            <span key={marca} className="epgrid-tick" style={{ left: `${pct(marca)}%` }}>
                                {relogio(marca)}
                            </span>
                        ))}
                    </div>
                </div>

                {/* Linhas de canal */}
                <div className="epgrid-rows">
                    {agoraPct >= 0 && agoraPct <= 100 && (
                        <div className="epgrid-now-layer">
                            <div className="epgrid-now-line" style={{ left: `${agoraPct}%` }} />
                        </div>
                    )}

                    {linhasVisiveis.map((canal, i) => {
                        const index = primeiraLinha + i;
                        const ehLinhaFocada = index === linha;
                        const programas = naJanela(canal.stream_id);
                        const buscando = carregando.has(canal.stream_id);
                        const jaVeio = epgPorCanal.has(canal.stream_id);

                        return (
                            <div
                                key={canal.stream_id}
                                className={`epgrid-row ${ehLinhaFocada ? 'is-focused-row' : ''}`}
                            >
                                <div className="epgrid-channel">
                                    {canal.stream_icon && !logosQuebrados.has(canal.stream_id)
                                        ? <img
                                            className="epgrid-logo"
                                            src={canal.stream_icon}
                                            alt=""
                                            onError={() => setLogosQuebrados(prev => new Set(prev).add(canal.stream_id))}
                                        />
                                        : <span className="epgrid-logo epgrid-logo-empty">📺</span>}
                                    <span className="epgrid-channel-name">{canal.name}</span>
                                </div>

                                <div className="epgrid-track">
                                    {programas.length === 0 && (
                                        <div className="epgrid-empty">
                                            {buscando
                                                ? t('common_loading')
                                                : falhou.has(canal.stream_id)
                                                    ? (desistiu.has(canal.stream_id)
                                                        ? t('aovivo_sem_resposta')
                                                        : t('aovivo_falhou_tentar'))
                                                    : !jaVeio ? t('common_loading') : t('epg_none')}
                                        </div>
                                    )}
                                    {programas.map((programa, pIndex) => {
                                        // Já vem recortado na borda da janela: um programa de
                                        // 3h numa janela de 2h30 não pode vazar pra fora
                                        const { left, width } = faixaDoPrograma(programa, janelaInicio, JANELA_MS);
                                        const estaNoAr = noAr(programa, nowMs);
                                        const passado = programa.end <= nowMs;
                                        const focadoAqui = ehLinhaFocada && pIndex === colunaFocada;
                                        const comLembrete = programa.start > nowMs
                                            && isReminded(canal, programa);

                                        return (
                                            <div
                                                key={`${programa.start}-${pIndex}`}
                                                className={`epgrid-prog${estaNoAr ? ' is-live' : ''}`
                                                    + `${passado ? ' is-past' : ''}`
                                                    + `${focadoAqui ? ' tv-focused' : ''}`}
                                                style={{ left: `${left}%`, width: `${width}%` }}
                                                title={programa.title}
                                            >
                                                <span className="epgrid-prog-time">{relogio(programa.start)}</span>
                                                <span className="epgrid-prog-title">
                                                    {comLembrete ? '⏰ ' : ''}{programa.title}
                                                </span>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        );
                    })}
                </div>

                {/* Detalhe do programa focado */}
                <div className="epgrid-detail">
                    {focado ? (
                        <>
                            <div className="epgrid-detail-head">
                                <span className="epgrid-detail-title">{focado.title}</span>
                                <span className="epgrid-detail-time">
                                    {relogio(focado.start)} – {relogio(focado.end)}
                                </span>
                            </div>
                            {focado.description && (
                                <p className="epgrid-detail-desc">{focado.description}</p>
                            )}
                        </>
                    ) : (
                        <span className="epgrid-detail-title">
                            {canalAtual ? canalAtual.name : t('epg_no_channel')}
                        </span>
                    )}
                    {aviso && <span className="epgrid-aviso">{aviso}</span>}
                </div>

                <div className="epgrid-hints">
                    <span>{t('epg_hint_ok')}</span>
                    <span>{t('hint_ch_page')}</span>
                    <span className="hint-red">{t('epg_hint_red')}</span>
                    <span className="hint-green">{t('epg_hint_green')}</span>
                    <span className="hint-yellow">{t('epg_hint_yellow')}</span>
                    <span className="hint-blue">{t('epg_hint_blue')}</span>
                    <span>{t('epg_hint_back')}</span>
                </div>
            </div>
        </div>
    );
}
