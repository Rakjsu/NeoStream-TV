// Home Page - Matching NeoStream Desktop

import { useState, useEffect, useLayoutEffect, useRef, useMemo } from 'react';
import { api } from '../services/api';
import type { VODStream, Series, Category } from '../types';
import { useTVNavigation } from '../hooks/useTVNavigation';
import { useTranslation } from '../hooks/useTranslation';
import { getLocale, type TranslationKey } from '../i18n';
import { useFocusZone } from '../contexts/FocusContext';
import { progressService, type MovieProgress, type SeriesProgress } from '../services/progressService';
import { storage } from '../services/storage';
import { addedEpoch, categoryAffinity, scoreRecommendations, spinRoulette, newEpisodes, normalizeSearch, searchNameOf } from '../services/catalogExtras';
import { usageStats } from '../services/usageStats';
import { amostraAleatoria, maioresPor } from '../services/homeRanking';
import { kidsFilter } from '../services/kidsFilter';
import { KidsSemCategoriaAviso } from '../components/KidsSemCategoriaAviso';
import { sectionVisibility } from '../services/sectionVisibility';
import { homeSnapshot } from '../services/homeSnapshot';
import { ContentDetailModal } from '../components/ContentDetailModal';
import { MoviePlayer } from '../components/MoviePlayer';
import { SeriesQueuePlayer } from '../components/SeriesQueuePlayer';
import { HomeHeader } from '../components/HomeHeader';
import { montarFilaOuAviso, DURACAO_DO_AVISO_DE_SERIE_MS, type EpisodeQueue, type ContextoDoPlay } from '../services/seriesPlayback';
import './Home.css';
import { accountService } from '../services/accountService';
import { escolhaDePerfil } from '../services/escolhaDePerfil';

/**
 * Capa do card. Sem endereço não se monta <img>: com src vazio o navegador
 * mostra o ícone de imagem quebrada com o texto do alt, e o onError nem roda.
 * O onError cobre o endereço que existe mas não carrega.
 */
function CardCapa({ src, alt, icon }: { src?: string; alt: string; icon: string }) {
    // Guarda QUAL endereço falhou, não um sim/não: o card do retrato monta com
    // o endereço de ontem, e se a lista nova traz outro para o mesmo título a
    // capa tem de ser tentada de novo
    const [falhou, setFalhou] = useState('');
    if (!src || falhou === src) return <div className="card-placeholder" aria-label={alt}>{icon}</div>;
    return <img decoding="async" src={src} alt={alt} onError={() => setFalhou(src)} />;
}

// Um Intl.NumberFormat por idioma, montado uma vez (toLocaleString refaz o formatador a cada chamada)
const formatosDeNumero = new Map<string, Intl.NumberFormat>();
function formatarNumero(valor: number): string {
    const locale = getLocale();
    let formato = formatosDeNumero.get(locale);
    if (!formato) {
        formato = new Intl.NumberFormat(locale);
        formatosDeNumero.set(locale, formato);
    }
    return formato.format(valor);
}

// Motivos que não vêm do provedor: o texto sai na hora de mostrar, no idioma de então
const MOTIVO_SEM_LISTA = '\u0001sem_lista';
const MOTIVO_SEM_PROVEDOR = '\u0001sem_provedor';

/** Falha da carga em dado (não em frase): a faixa traduz ao desenhar. */
type ErroDaCarga =
    | { tipo: 'motivo'; motivo: string }
    | { tipo: 'partes'; nomes: TranslationKey[]; motivos: string[] };

/** Identidade do card na fileira (filme e série podem ter o mesmo número). */
const idDe = (item: VODStream | Series) => 'stream_id' in item ? `m${item.stream_id}` : `s${item.series_id}`;

/** Ordem das seções na tela, de cima para baixo (a mesma do array `sections`). */
const ORDEM_DAS_SECOES = ['stats', 'continue', 'seed', 'top10', 'newepisodes', 'recommendations', 'series', 'movies', 'quick'];

type ContinueItem =
    | { kind: 'movie'; progress: MovieProgress }
    | { kind: 'series'; progress: SeriesProgress };

interface PlayableMovie {
    id: string;
    name: string;
    poster?: string;
    container?: string;
    /** Versão a tocar quando já se sabe que a salva sumiu (= o id do grupo). Decidido UMA vez, no OK */
    streamId?: number;
    /** A lista conferiu que a versão salva existe: falha dela não é "versão que sumiu" */
    versaoConfirmada?: boolean;
}

interface HomeProps {
    onNavigate?: (page: string) => void;
    /** Voltar na Home é o pedido de saída — a cadeia inteira vive no App. */
    onRequestExit: () => void;
    /** Qualquer movimento no controle cancela o aviso de saída. */
    onCancelExit: () => void;
}

interface ContentCounts {
    live: number;
    vod: number;
    series: number;
}

export function Home({ onNavigate , onRequestExit, onCancelExit}: HomeProps) {
    const { t } = useTranslation();
    const { focusZone, setFocusZone } = useFocusZone();
    // Com o foco no menu lateral nenhum card da Home fica aceso: dois itens
    // com realce ao mesmo tempo escondem onde a pessoa está
    const noConteudo = focusZone === 'content';
    // Seções desligadas nas Configurações: a Home também as esconde (cartão,
    // atalho, fileiras) e não baixa o catálogo delas
    const [secoes] = useState(() => sectionVisibility.get());
    // Perfil Kids e chave do retrato ficam presos à MONTAGEM: a troca de perfil
    // não recarrega o app, e a carga em andamento não pode ler o perfil novo
    // na hora de filtrar ou de gravar
    const [kidsActive] = useState(() => kidsFilter.isKidsActive());
    const [kidsAssinatura] = useState(() => kidsFilter.assinatura());
    const [chaveRetrato] = useState(() => homeSnapshot.chave());
    // Retrato da Home da última vez (fileiras já montadas): aparece na hora e
    // é trocado quando a lista nova chega. Tira o que já foi assistido desde
    // então; as recomendações ficam como estão para não trocarem sob o foco.
    const [retrato] = useState(() => {
        const s = homeSnapshot.read(kidsAssinatura, secoes.tv, secoes.vod);
        if (!s) return null;
        const filmesVistos = progressService.getMovieIdsWithProgress();
        const seriesVistas = progressService.getSeriesIdsWithProgress();
        const naoVisto = (item: VODStream | Series) => 'stream_id' in item
            ? !filmesVistos.has(String(item.stream_id))
            : !seriesVistas.has(String(item.series_id));
        const itens = s.seedRow ? s.seedRow.itens.filter(naoVisto) : [];
        return {
            ...s,
            recommendations: s.recommendations.filter(naoVisto),
            seedRow: s.seedRow && itens.length >= 4 ? { nome: s.seedRow.nome, itens } : null,
            // O selo pode ter sido visto depois do retrato
            newEpisodesList: s.newEpisodesList.filter(x => newEpisodes.has(String(x.series_id), x.last_modified || '0')),
        };
    });
    // Um "..." por cartão: o que chegou aparece sem esperar a lista mais lenta
    const [carregando, setCarregando] = useState<Record<string, boolean>>(
        () => ({ live: !retrato, movies: !retrato, series: !retrato })
    );
    const [counts, setCounts] = useState<ContentCounts>(retrato?.counts ?? { live: 0, vod: 0, series: 0 });
    const [recentMovies, setRecentMovies] = useState<VODStream[]>(retrato?.recentMovies ?? []);
    const [recentSeries, setRecentSeries] = useState<Series[]>(retrato?.recentSeries ?? []);
    const [recommendations, setRecommendations] = useState<(VODStream | Series)[]>(retrato?.recommendations ?? []);
    // "Porque você assistiu X" (item 27): semente EXPLÍCITA e nomeada, ao
    // contrário da fileira de recomendações, que é afinidade anônima
    const [seedRow, setSeedRow] = useState<{ nome: string; itens: (VODStream | Series)[] } | null>(retrato?.seedRow ?? null);
    // Foco por ID de seção: as seções condicionais (continue/newepisodes)
    // entram ASSINCRONAMENTE e deslocariam um índice posicional
    const [foco, setFoco] = useState({ secao: 'stats', item: 0 });
    // Ids dos cards de cada fileira na última tela desenhada: a carga usa para
    // manter o foco no mesmo card quando troca as fileiras
    const idsRef = useRef<Record<string, string[]>>({});
    // Séries cuja ficha foi aberta nesta visita (a carga em andamento lê aqui)
    const episodiosVistosRef = useRef<Set<string>>(new Set());

    // Continuar assistindo. O progresso é do perfil, mas pode ter títulos de antes
    // da migração de escopo: no Kids a fileira só traz o que existe no catálogo
    // já filtrado pelo adulto (ids chegam com as listas; sem eles, nada).
    const catalogoKidsRef = useRef<{ filmes: Set<string>; series: Set<string> } | null>(null);
    const doPerfil = (lista: ContinueItem[]): ContinueItem[] => {
        if (!kidsActive) return lista;
        const catalogo = catalogoKidsRef.current;
        if (!catalogo) return [];
        return lista.filter(item => item.kind === 'movie'
            ? catalogo.filmes.has(String(item.progress.id))
            : catalogo.series.has(String(item.progress.seriesId)));
    };
    const [continueItems, setContinueItems] = useState<ContinueItem[]>(() =>
        kidsFilter.isKidsActive() ? [] : progressService.getContinueWatching()
    );
    // OK num pôster abria a página Filmes inteira, no topo, sem o item
    // selecionado — o usuário perdia o que tinha achado. O clique no card
    // (ponteiro do controle, mouse) continuou fazendo isso até o T038: os
    // dois caminhos abrem a ficha, e o cliqueIgualAoOk.test cobra a paridade
    const [detailItem, setDetailItem] = useState<VODStream | Series | null>(null);
    // A Home engolia qualquer falha e mostrava "0 canais / 0 filmes / 0
    // séries" sem uma palavra: o usuário concluía que a lista tinha sido
    // cancelada, não que a rede tinha caído
    const [erroDaCarga, setErroDaCarga] = useState<ErroDaCarga | null>(null);
    const textoDoMotivo = (motivo: string) => motivo === MOTIVO_SEM_LISTA ? t('home_list_invalid')
        : motivo === MOTIVO_SEM_PROVEDOR ? t('home_load_error') : motivo;
    let loadError = '';
    if (erroDaCarga?.tipo === 'motivo') {
        loadError = textoDoMotivo(erroDaCarga.motivo);
    } else if (erroDaCarga) {
        const { nomes, motivos } = erroDaCarga;
        // Motivo igual em todas aparece uma vez só ("Séries, Filmes. Tempo esgotado.")
        loadError = motivos.every(m => m === motivos[0])
            ? t('home_load_failed_some', { names: nomes.map(nome => t(nome)).join(', '), reason: textoDoMotivo(motivos[0]) })
            : t('home_load_failed_each', {
                names: nomes.map((nome, i) => `${t(nome)} (${textoDoMotivo(motivos[i]).replace(/\.$/, '')})`).join(', '),
            });
    }
    const [playingMovie, setPlayingMovie] = useState<PlayableMovie | null>(null);
    const [seriesQueue, setSeriesQueue] = useState<EpisodeQueue | null>(null);
    // T135: OK num card de série do Continuar Assistindo que não achou o que
    // tocar (painel sem episódio, rede caída). Aqui não há ficha aberta pra
    // mostrar o motivo — sem isto o OK simplesmente não respondia.
    const [avisoSerie, setAvisoSerie] = useState('');
    // T44: OK num card de série baixa a lista de episódios (até 30 s). Nesse
    // tempo a tela dizia nada e aceitava outro OK: a lista chegava e abria um
    // 2º player por cima do que a pessoa tinha aberto. `abrindoSerie` é o nome
    // mostrado; o número do pedido descarta a resposta que chega depois de o
    // pedido ter sido cancelado (Voltar); o ref barra OK e setas na espera.
    const [abrindoSerie, setAbrindoSerie] = useState('');
    const pedidoDaSerieRef = useRef(0);
    const esperandoSerieRef = useRef(false);
    const cancelarAberturaDaSerie = () => {
        pedidoDaSerieRef.current++;
        esperandoSerieRef.current = false;
        setAbrindoSerie('');
    };

    // Top 10 pelos mais assistidos locais (item 33)
    const [topItems, setTopItems] = useState<Array<VODStream | Series>>(retrato?.topItems ?? []);

    // Novos episódios de séries seguidas + roleta 🎲
    const [newEpisodesList, setNewEpisodesList] = useState<Series[]>(retrato?.newEpisodesList ?? []);
    // Séries cuja ficha já foi aberta nesta visita: o selo some ao voltar
    const [episodiosVistos, setEpisodiosVistos] = useState<Set<string>>(() => new Set());
    // A marca pode mudar por fora (ficha aberta pela busca por cima da Home): refaz o selo
    const [marcaTick, setMarcaTick] = useState(0);
    useEffect(() => newEpisodes.subscribe(() => setMarcaTick(n => n + 1)), []);
    // Calculado uma vez por mudança: por card, relia o localStorage a cada seta (T022)
    const comNovosEpisodios = useMemo(() => {
        void marcaTick;
        return new Set(newEpisodesList.filter(s => newEpisodes.has(String(s.series_id), s.last_modified || '0')).map(s => String(s.series_id)));
    }, [newEpisodesList, marcaTick]);
    // Ids de stream da lista de filmes que chegou (null = ainda não chegou):
    // o Continuar Assistindo confere se a versão salva ainda existe
    // Lista de filmes que chegou (null = ainda não chegou) e seus stream_id. Sem
    // Map por título: o casamento do Top 10 é medido para não montar um
    const filmesDaListaRef = useRef<{ lista: VODStream[]; ids: Set<number> } | null>(null);
    // last_modified da lista de séries que chegou: o OK no Continuar Assistindo
    // marca o selo com ele, não com o do render em que o OK começou (a lista
    // pode chegar enquanto os episódios vêm)
    const serieModificadaRef = useRef<Map<string, string>>(new Map());
    const rouletteRef = useRef<{ pool: VODStream[]; affinity: Map<string, number> } | null>(null);
    // Card da fileira "Continuar Assistindo" que foi pro player (T132): na
    // volta a fileira se REORDENA (o recém-assistido vai pra frente) e o foco
    // tem de ir junto com ele, não ficar no índice antigo
    const tocadoDaFileiraRef = useRef<string | null>(null);

    // O aviso some sozinho; o timer morre com ele ou com a Home (T135)
    useEffect(() => {
        if (!avisoSerie) return;
        const timer = setTimeout(() => setAvisoSerie(''), DURACAO_DO_AVISO_DE_SERIE_MS);
        return () => clearTimeout(timer);
    }, [avisoSerie]);

    // Fetch data
    useEffect(() => {
        // A Home desmontada (troca de perfil, outra tela) larga a carga: não
        // grava retrato, não semeia selo e não mexe em estado
        let cancelado = false;
        // Fileira trocada debaixo do foco: o foco segue o MESMO card (por id);
        // se ele saiu, o render limita o índice ao novo fim (ou passa à
        // seção seguinte, se a fileira sumiu)
        const reancorar = (secao: string, novos: string[]) => {
            const antigos = idsRef.current[secao] ?? [];
            setFoco(f => {
                if (f.secao !== secao) return f;
                const idFocado = antigos[f.item];
                const i = idFocado === undefined ? -1 : novos.indexOf(idFocado);
                return i >= 0 ? { secao, item: i } : f;
            });
        };

        async function fetchData() {
            try {
                // Cada lista cai sozinha (Promise.allSettled não existe no
                // Chromium 69): uma que trava não leva as outras duas junto.
                // Seção desligada nas Configurações nem é baixada. O que cada
                // lista tem de seu (contador, fileira de recentes) aparece
                // quando ELA chega, sem esperar a mais lenta.
                const falhas: Array<{ nome: TranslationKey; erro: unknown }> = [];
                const baixar = <T extends { category_id: string }>(
                    nome: TranslationKey,
                    cartao: string,
                    ativa: boolean,
                    lista: () => Promise<T[]>,
                    categorias: () => Promise<Category[]>,
                    aoChegar: (itens: T[]) => void,
                ): Promise<T[] | null> => {
                    if (!ativa) return Promise.resolve(null);
                    // kidsActive vem da montagem: o perfil pode mudar enquanto
                    // a lista baixa, e o filtro tem de ser o de quem pediu
                    return Promise.all([lista(), kidsActive ? categorias() : Promise.resolve([] as Category[])])
                        // 200 com algo que não é lista (null, objeto de erro) é
                        // falha: vira aviso e preserva o retrato, em vez de
                        // quebrar a tela ou regravá-lo como se tudo tivesse chegado
                        .then(([itens, cats]) => {
                            if (!Array.isArray(itens)) throw new Error(MOTIVO_SEM_LISTA);
                            return [itens, cats] as [T[], Category[]];
                        })
                        // Gate do perfil Kids: precisa dos nomes das categorias.
                        // Sem elas a lista INTEIRA sai: filtro aberto é pior
                        // que fileira ausente
                        .then(([itens, cats]) => (kidsActive ? kidsFilter.apply(itens, cats, true).items : itens))
                        .catch(erro => { falhas.push({ nome, erro }); return null; })
                        .then(itens => {
                            if (cancelado) return itens;
                            // Lista que falhou deixa o que o retrato mostrava
                            if (itens) aoChegar(itens);
                            setCarregando(c => ({ ...c, [cartao]: false }));
                            return itens;
                        });
                };
                // Novidades: os 15 mais recentes. Escolha LINEAR, com a chave
                // calculada uma vez por item — o que estava aqui copiava e
                // ordenava o catálogo inteiro, e a das séries ainda construía
                // um `Date` DENTRO do comparador (dois por comparação).
                const [liveOuNull, moviesOuNull, seriesOuNull] = await Promise.all([
                    baixar('home_channels', 'live', secoes.tv, () => api.getLiveStreams(), () => api.getLiveCategories(),
                        itens => setCounts(c => ({ ...c, live: itens.length }))),
                    baixar('common_movies', 'movies', secoes.vod, () => api.getVODStreams(), () => api.getVodCategories(),
                        itens => {
                            const recentes = maioresPor(itens as VODStream[], addedEpoch, 15);
                            reancorar('movies', recentes.map(idDe));
                            setCounts(c => ({ ...c, vod: itens.length }));
                            setRecentMovies(recentes);
                        }),
                    baixar('common_series', 'series', secoes.vod, () => api.getSeries(), () => api.getSeriesCategories(),
                        itens => {
                            serieModificadaRef.current = new Map((itens as Series[]).map(x => [String(x.series_id), x.last_modified || '0']));
                            const recentes = maioresPor(itens as Series[], addedEpoch, 15);
                            reancorar('series', recentes.map(idDe));
                            setCounts(c => ({ ...c, series: itens.length }));
                            setRecentSeries(recentes);
                        }),
                ]);
                if (cancelado) return;
                const streams = liveOuNull || [];
                const movies = (moviesOuNull || []) as VODStream[];
                if (moviesOuNull) filmesDaListaRef.current = { lista: movies, ids: new Set(movies.map(m => Number(m.stream_id))) };
                const series = (seriesOuNull || []) as Series[];
                if (kidsActive && moviesOuNull && seriesOuNull) {
                    catalogoKidsRef.current = {
                        filmes: new Set(movies.map(m => String(m.stream_id))),
                        series: new Set(series.map(s => String(s.series_id))),
                    };
                    setContinueItems(doPerfil(progressService.getContinueWatching()));
                }
                if (falhas.length > 0) {
                    console.error('Failed to fetch data:', falhas.map(f => f.erro));
                    const motivo = (e: unknown) => (e instanceof Error && e.message ? e.message : MOTIVO_SEM_PROVEDOR);
                    const total = (secoes.tv ? 1 : 0) + (secoes.vod ? 2 : 0);
                    const motivos = falhas.map(f => motivo(f.erro));
                    // Tudo caiu: só o motivo. Parte caiu: qual lista faltou E o
                    // porquê, curto para caber na faixa em 130%. A frase é
                    // montada ao desenhar (erroDaCarga), no idioma de então
                    setErroDaCarga(falhas.length === total
                        ? { tipo: 'motivo', motivo: motivos[0] }
                        : { tipo: 'partes', nomes: falhas.map(f => f.nome), motivos });
                }

                // Filmes OU séries caíram com o retrato na tela: as fileiras
                // que cruzam as duas listas (recomendações, semente, Top 10,
                // novos episódios) ficam como o retrato as trouxe, em vez de
                // serem refeitas com meia lista e sumirem debaixo do foco
                const preservar = retrato !== null && secoes.vod && (!moviesOuNull || !seriesOuNull);
                const sortedMovies = maioresPor(movies, addedEpoch, 15);
                const sortedSeries = maioresPor(series, addedEpoch, 15);

                // Recomendações por afinidade de categoria (histórico + favoritos);
                // sem histórico, cai no aleatório de antes
                const movieIdsWatched = progressService.getMovieIdsWithProgress();
                const seriesIdsWatched = progressService.getSeriesIdsWithProgress();
                const favorites = storage.getFavorites();
                const favMovieIds = new Set(favorites.filter(f => f.type === 'movie').map(f => f.id));
                const favSeriesIds = new Set(favorites.filter(f => f.type === 'series').map(f => f.id));

                const likedCategoryIds: string[] = [];
                for (const movie of movies) {
                    const id = String(movie.stream_id);
                    if (movieIdsWatched.has(id) || favMovieIds.has(id)) likedCategoryIds.push(movie.category_id);
                }
                for (const s of series) {
                    const id = String(s.series_id);
                    if (seriesIdsWatched.has(id) || favSeriesIds.has(id)) likedCategoryIds.push(s.category_id);
                }
                const affinity = categoryAffinity(likedCategoryIds);

                const unwatchedMovies = movies.filter(m => !movieIdsWatched.has(String(m.stream_id)));
                const unwatchedSeries = series.filter(s => !seriesIdsWatched.has(String(s.series_id)));

                let recommended: (VODStream | Series)[] = [];
                if (affinity.size > 0) {
                    // Pré-filtro pelas categorias com afinidade: evita ordenar
                    // o catálogo inteiro no main thread da TV
                    const affineMovies = unwatchedMovies.filter(m => affinity.has(m.category_id));
                    const affineSeries = unwatchedSeries.filter(s => affinity.has(s.category_id));
                    recommended = [
                        ...scoreRecommendations(affineMovies, affinity).slice(0, 8),
                        ...scoreRecommendations(affineSeries, affinity).slice(0, 7),
                    ];
                }
                if (recommended.length < 5) {
                    // Sorteio por índice. Ordenar o catálogo inteiro com um
                    // comparador aleatório custava três varreduras e nem
                    // embaralhava direito — comparador que muda de resposta
                    // não produz permutação uniforme.
                    recommended = amostraAleatoria(
                        [...amostraAleatoria(movies, 8), ...amostraAleatoria(series, 7)],
                        15,
                    );
                }
                if (!preservar) {
                    if (!retrato || retrato.recommendations.length === 0) {
                        setRecommendations(recommended);
                    } else {
                        // Com retrato na tela, as recomendações dele ficam na
                        // MESMA ordem (sortear de novo trocaria a fileira
                        // debaixo do foco), mas cada item passa ao completo da
                        // lista (com sinopse e gênero); o que saiu do painel sai
                        const precisa = new Set(retrato.recommendations.map(idDe));
                        const achados: Record<string, VODStream | Series> = {};
                        for (const lista of [movies, series]) {
                            for (const item of lista) {
                                const k = idDe(item);
                                if (precisa.has(k)) achados[k] = item;
                            }
                        }
                        const mantidas = retrato.recommendations.flatMap(item => {
                            const completo = achados[idDe(item)];
                            return completo ? [completo] : [];
                        });
                        const finais = mantidas.length > 0 ? mantidas : recommended;
                        reancorar('recommendations', finais.map(idDe));
                        setRecommendations(finais);
                    }
                }

                // Fileira com SEMENTE nomeada (item 27). Resolver a semente
                // contra `movies`/`series` — que já passaram pelo gate kids —
                // é o que impede o título "Porque você assistiu <adulto>" de
                // aparecer num perfil infantil: o progresso não passa por gate
                // nenhum, o catálogo passa.
                const sementes = progressService.getWatchSeeds();
                let fileiraDaSemente: { nome: string; itens: (VODStream | Series)[] } | null = null;
                for (const semente of sementes) {
                    const noCatalogo: VODStream | Series | undefined = semente.kind === 'movie'
                        ? movies.find(m => String(m.stream_id) === semente.id)
                        : series.find(sr => String(sr.series_id) === semente.id);
                    if (!noCatalogo) continue;

                    const categoria = noCatalogo.category_id;
                    const candidatos: (VODStream | Series)[] = [
                        ...unwatchedMovies.filter(m => m.category_id === categoria),
                        ...unwatchedSeries.filter(sr => sr.category_id === categoria),
                    ].filter(item => getId(item) !== getId(noCatalogo));

                    // Menos de 4 não vira fileira: uma linha com dois cards
                    // parece defeito e ainda rouba um degrau do D-pad
                    if (candidatos.length < 4) continue;
                    candidatos.sort((a, b) => (b.rating_5based || 0) - (a.rating_5based || 0));
                    fileiraDaSemente = { nome: semente.name, itens: candidatos.slice(0, 12) };
                    break;
                }
                if (!preservar) {
                    reancorar('seed', fileiraDaSemente?.itens.map(idDe) ?? []);
                    setSeedRow(fileiraDaSemente);
                }
                let topFinal: Array<VODStream | Series> = [];

                // Top 10 (item 33): mais assistidos pelo tempo local, casados
                // com o catálogo por nome normalizado
                // Pede folga: entradas 'live' e sem match no catálogo comem vagas
                const usage = usageStats.summary(40);
                if (usage.topItems.length > 0) {
                    // Casamento INVERTIDO (T034): as ≤ 40 entradas do uso é que
                    // viram chaves, e o catálogo só é conferido contra elas. O
                    // nome de cada título vem do searchNameOf (memo por objeto):
                    // a api devolve os MESMOS objetos a cada volta pra Home, e
                    // o NFD do catálogo inteiro era refeito a cada remontagem.
                    const entradas: Array<[string, string | undefined]> = [];
                    const alvos = new Set<string>();
                    for (const entry of usage.topItems) {
                        if (entry.kind === 'live') continue;
                        // Nome COMPLETO primeiro (é o que foi gravado); só cai
                        // no prefixo pra episódio ("Série - T1 E2")
                        const full = normalizeSearch(entry.name || '');
                        const prefixo = full.includes(' - ') ? full.split(' - ')[0] : undefined;
                        entradas.push([full, prefixo]);
                        alvos.add(full);
                        if (prefixo !== undefined) alvos.add(prefixo);
                    }
                    // Nome repetido no catálogo: o ÚLTIMO vence, e série vence
                    // filme de mesmo nome — a mesma regra do Map de antes
                    const byName = new Map<string, VODStream | Series>();
                    for (const lista of [movies, series]) {
                        for (const item of lista) {
                            const nome = searchNameOf(item);
                            if (alvos.has(nome)) byName.set(nome, item);
                        }
                    }
                    const top: Array<VODStream | Series> = [];
                    for (const [full, prefixo] of entradas) {
                        const found = byName.get(full)
                            || (prefixo !== undefined ? byName.get(prefixo) : undefined);
                        if (found && !top.includes(found)) top.push(found);
                        if (top.length >= 10) break;
                    }
                    topFinal = top;
                }
                // Sempre: histórico apagado nas Configurações esvazia o Top 10
                // que o retrato ainda trazia
                if (!preservar) {
                    reancorar('top10', topFinal.map(idDe));
                    setTopItems(topFinal);
                }

                // Pool da roleta 🎲 (filmes não vistos, ponderados pelo gosto)
                // Lista de filmes que falhou: pool vazio; o sorteio usa os da tela
                if (moviesOuNull) rouletteRef.current = { pool: unwatchedMovies, affinity };

                // Novos episódios de séries seguidas (diff de last_modified).
                // As séries cuja ficha foi aberta nesta visita já foram vistas
                // no last_modified que a lista traz agora: a ficha aberta pelo
                // retrato marcou o antigo, e sem isto o selo voltava
                for (const s of series) {
                    if (episodiosVistosRef.current.has(String(s.series_id))) {
                        newEpisodes.markSeenAvancando(String(s.series_id), s.last_modified || '0');
                    }
                }
                const followedIds = new Set([...seriesIdsWatched, ...favSeriesIds]);
                const followedSeries = series.filter(s => followedIds.has(String(s.series_id)));
                newEpisodes.seed(followedSeries.map(s => ({
                    seriesId: String(s.series_id),
                    lastModified: s.last_modified || '0',
                })));
                const novosEpisodios = followedSeries
                    .filter(s => newEpisodes.has(String(s.series_id), s.last_modified || '0'))
                    .slice(0, 15);
                if (!preservar) {
                    // Na tela, a série aberta nesta visita fica na fileira (só o
                    // selo some): tirá-la mudaria o card sob o foco ao fechar a ficha
                    // (só a que JÁ estava na fileira: série em dia aberta enquanto a
                    // lista carregava não ganha fileira nem card sem selo)
                    const naFileira = new Set(idsRef.current.newepisodes ?? []);
                    const daTela = followedSeries
                        .filter(s => (episodiosVistosRef.current.has(String(s.series_id))
                            && naFileira.has(`s${s.series_id}`))
                            || newEpisodes.has(String(s.series_id), s.last_modified || '0'))
                        .slice(0, 15);
                    reancorar('newepisodes', daTela.map(idDe));
                    setNewEpisodesList(daTela);
                }

                // A ficha aberta sobre o item podado do retrato passa ao
                // completo (com sinopse), como Filmes faz
                setDetailItem(aberta => {
                    if (!aberta) return aberta;
                    const completo = 'stream_id' in aberta
                        ? movies.find(m => m.stream_id === aberta.stream_id)
                        : series.find(x => x.series_id === aberta.series_id);
                    return completo ?? aberta;
                });

                // Só retrato de lista COMPLETA (nada falhou) e já filtrada
                // pelo Kids. Perfil e chave são os da MONTAGEM: ler o perfil
                // ativo agora gravaria o catálogo adulto na chave do Kids
                if (falhas.length === 0) {
                    homeSnapshot.write({
                        kids: kidsAssinatura,
                        tv: secoes.tv,
                        vod: secoes.vod,
                        counts: { live: streams.length, vod: movies.length, series: series.length },
                        recentMovies: sortedMovies,
                        recentSeries: sortedSeries,
                        recommendations: recommended,
                        seedRow: fileiraDaSemente,
                        topItems: topFinal,
                        newEpisodesList: novosEpisodios,
                    }, chaveRetrato);
                }

            } catch (error) {
                if (cancelado) return;
                console.error('Failed to fetch data:', error);
                // Mostrar "0 canais / 0 filmes / 0 séries" sem uma palavra
                // fazia o usuário concluir que a lista dele foi cancelada
                setErroDaCarga({ tipo: 'motivo', motivo: error instanceof Error ? error.message : MOTIVO_SEM_PROVEDOR });
            } finally {
                if (!cancelado) setCarregando({ live: false, movies: false, series: false });
            }
        }

        fetchData();
        return () => { cancelado = true; };
        // Só na montagem: `retrato` e `secoes` são lidos uma vez, de propósito
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // TV Navigation - seções dinâmicas ("continue"/"newepisodes" condicionais)
    // A ORDEM aqui tem que ser a MESMA do DOM, senão ↓ move o foco pra cima na
    // tela. E seção sem item nenhum não pode entrar: o foco sumia por três
    // apertos de ↓ numa playlist só de canais.
    // Cartões do topo e atalhos por ID, não por posição: com uma seção
    // desligada o array encolhe, e o OK segue abrindo a tela do cartão focado
    const statCards = [
        ...(secoes.tv ? [{ id: 'live', classe: 'stat-card-live', icone: '📺', rotulo: t('home_channels'), total: counts.live }] : []),
        ...(secoes.vod ? [
            { id: 'movies', classe: 'stat-card-vod', icone: '🎬', rotulo: t('common_movies'), total: counts.vod },
            { id: 'series', classe: 'stat-card-series', icone: '🍿', rotulo: t('common_series'), total: counts.series },
        ] : []),
    ];
    const quickItems = [
        ...(secoes.tv ? [{ id: 'live', icone: '🔴', rotulo: t('common_live') }] : []),
        ...(secoes.vod ? [
            { id: 'movies', icone: '🎥', rotulo: t('common_movies') },
            { id: 'series', icone: '🍿', rotulo: t('common_series') },
        ] : []),
        { id: 'favorites', icone: '❤️', rotulo: t('common_favorites') },
        { id: 'settings', icone: '⚙️', rotulo: t('sidebar_settings') },
        ...(secoes.vod ? [{ id: 'roulette', icone: '🎲', rotulo: t('home_surprise') }] : []),
    ];
    const sections = [
        ...(statCards.length > 0 ? [{ id: 'stats', items: statCards.length }] : []),
        ...(continueItems.length > 0 ? [{ id: 'continue', items: continueItems.length }] : []),
        ...(seedRow ? [{ id: 'seed', items: seedRow.itens.length }] : []),
        ...(topItems.length > 0 ? [{ id: 'top10', items: topItems.length }] : []),
        ...(newEpisodesList.length > 0 ? [{ id: 'newepisodes', items: newEpisodesList.length }] : []),
        ...(recommendations.length > 0 ? [{ id: 'recommendations', items: recommendations.length }] : []),
        ...(recentSeries.length > 0 ? [{ id: 'series', items: recentSeries.length }] : []),
        ...(recentMovies.length > 0 ? [{ id: 'movies', items: recentMovies.length }] : []),
        { id: 'quick', items: quickItems.length }
    ];

    // Foco efetivo: a carga troca fileiras debaixo dele. Seção que sumiu passa
    // o foco à seguinte que existe; índice além do fim cai no último card
    const existe = (id: string) => sections.some(s => s.id === id);
    const focusedSectionId = existe(foco.secao)
        ? foco.secao
        : ORDEM_DAS_SECOES.slice(ORDEM_DAS_SECOES.indexOf(foco.secao) + 1).find(existe) ?? 'quick';
    const focusedItem = foco.secao === focusedSectionId
        ? Math.min(foco.item, Math.max(0, (sections.find(s => s.id === focusedSectionId)?.items ?? 1) - 1))
        : 0;

    useLayoutEffect(() => {
        idsRef.current = {
            seed: seedRow?.itens.map(idDe) ?? [],
            top10: topItems.map(idDe),
            newepisodes: newEpisodesList.map(idDe),
            recommendations: recommendations.map(idDe),
            series: recentSeries.map(idDe),
            movies: recentMovies.map(idDe),
        };
    });

    const sectionIndex = (id: string) => sections.findIndex(s => s.id === id);
    const focusedSection = Math.max(0, sectionIndex(focusedSectionId));

    const chaveDoContinue = (item: ContinueItem) =>
        item.kind === 'movie' ? `m-${item.progress.id}` : `s-${item.progress.seriesId}`;

    /**
     * Troca a fileira "Continuar Assistindo" e REANCORA o foco se ele está
     * nela (T132). É a ÚNICA fileira da Home que muda depois do fetch, e muda
     * debaixo do foco: na volta do player o filme que acabou sai dela e o que
     * foi só adiantado vai pra frente. O foco segue o card `seguir` se ele
     * ficou; senão fica na mesma posição, limitada ao novo fim (o índice cru
     * além do fim deixava a Home sem realce e o OK sem efeito); e, se a
     * fileira sumiu, desce pra seção que ocupa o lugar dela, em vez de cair
     * nos contadores do topo (onde o OK abre a TV ao Vivo).
     */
    const reancorarContinue = (restantes: ContinueItem[], seguir: string | null = null) => {
        setContinueItems(restantes);
        if (focusedSectionId !== 'continue') return;
        if (restantes.length === 0) {
            setFoco({ secao: sections[focusedSection + 1]?.id ?? 'stats', item: 0 });
            return;
        }
        const alvo = seguir === null ? -1 : restantes.findIndex(item => chaveDoContinue(item) === seguir);
        setFoco({ secao: 'continue', item: alvo >= 0 ? alvo : Math.min(focusedItem, restantes.length - 1) });
    };

    /** Volta do player (filme ou série): relê a fileira e reancora o foco. */
    const refreshContinue = () => {
        const seguir = tocadoDaFileiraRef.current;
        tocadoDaFileiraRef.current = null;
        reancorarContinue(doPerfil(progressService.getContinueWatching()), seguir);
    };

    // 🔴 na fileira "Continuar Assistindo" tira o card focado (T029). Antes
    // não havia tecla nenhuma pra isso: o filme largado aos 4 minutos ficava
    // na primeira fileira da primeira tela até o LRU de 50 expulsá-lo. Um
    // toque, como o 🔴 de Favoritos e Minha Lista — e aqui nem é remoção:
    // só ESCONDE (ver progressService.hideFromContinueWatching), o ponto de
    // retomada fica, e assistir de novo traz o card de volta.
    const tirarDaFileira = () => {
        const item = continueItems[focusedItem];
        if (!item) return;
        progressService.hideFromContinueWatching(
            item.kind,
            item.kind === 'movie' ? item.progress.id : item.progress.seriesId
        );
        // A fileira some → o foco vai pra seção seguinte; senão fica na mesma
        // posição, agora no card seguinte
        reancorarContinue(doPerfil(progressService.getContinueWatching()));
    };

    // Roleta 🎲: filme não visto, ponderado pelas categorias que o usuário curte
    const surpriseMe = () => {
        // A lista de filmes ainda não chegou (a Home já aparece pelo retrato) ou
        // falhou: sorteia entre os filmes que estão na tela, em vez de um OK mudo
        const data = (rouletteRef.current && rouletteRef.current.pool.length > 0 ? rouletteRef.current : null) ?? (() => {
            const naTela = [...recentMovies, ...recommendations.filter((x): x is VODStream => 'stream_id' in x)];
            return naTela.length > 0 ? { pool: naTela, affinity: new Map<string, number>() } : null;
        })();
        if (!data || data.pool.length === 0) {
            setAvisoSerie(t('home_roulette_unavailable'));
            return;
        }
        // Refiltra na hora do sorteio: o pool do fetch pode conter um filme
        // que o usuário acabou de assistir nesta mesma sessão
        const watched = progressService.getMovieIdsWithProgress();
        const pool = data.pool.filter(m => !watched.has(String(m.stream_id)));
        const pick = spinRoulette(pool.length > 0 ? pool : data.pool, data.affinity);
        if (pick) {
            setPlayingMovie({
                id: String(pick.stream_id),
                name: pick.name,
                poster: pick.stream_icon || pick.cover,
                container: pick.container_extension,
            });
        }
    };

    /** Abre a ficha do título (mesmo caminho de Filmes, Séries e Favoritos). */
    const openDetail = (item: VODStream | Series) => {
        cancelarAberturaDaSerie();
        // Abrir a ficha de uma série, por QUALQUER fileira, é ver o episódio
        // novo: marca como visto (o selo some, no perfil de quem abriu) e
        // esconde o selo do card já, sem tirá-lo da fileira (o foco fica)
        if ('series_id' in item) {
            newEpisodes.markSeenAvancando(String(item.series_id), item.last_modified || '0');
            episodiosVistosRef.current.add(String(item.series_id));
            setEpisodiosVistos(prev => new Set(prev).add(String(item.series_id)));
        }
        setDetailItem(item);
    };

    /**
     * Monta a fila de episódios a partir da ficha e começa a tocar. Sem fila,
     * devolve o aviso — a ficha continua aberta e o mostra (T135).
     */
    const playSeriesFromDetail = async (serie: Series, season?: number, episode?: number, ctx?: ContextoDoPlay) => {
        const { fila, aviso } = await montarFilaOuAviso(
            String(serie.series_id),
            serie.name,
            serie.cover || '',
            // Sem default (T133): um `?? 1` aqui virava "T1 E1" para série
            // sem T1, e temporada sem episódio caía no 1º da SÉRIE, não no
            // da temporada. Sem valor, o buildEpisodeQueue já resolve.
            season,
            episode,
            ctx?.info
        );
        if (ctx && !ctx.vale()) return null;
        if (!fila) return aviso;
        setSeriesQueue(fila);
        setDetailItem(null);
        return null;
    };

    /**
     * Abre o filme decidindo AGORA o que fazer com a versão salva (o MoviePlayer
     * congela a escolha; recalcular a cada render trocaria o vídeo no meio):
     * - lista chegou e a versão não está nela: toca o filme do GRUPO, com o
     *   nome e o container dele (não os da versão morta);
     * - lista chegou e a versão está: avisa o player, que não troca por queda;
     * - lista pendente: o player decide sozinho, só por "não existe".
     */
    const abrirFilme = (filme: PlayableMovie) => {
        const salvo = progressService.getMovie(filme.id)?.streamId;
        const catalogo = filmesDaListaRef.current;
        // Campos um a um: o registro de progresso também tem `streamId`, que
        // aqui significaria "forçar esta versão"
        const base = { id: filme.id, name: filme.name, poster: filme.poster, container: filme.container };
        if (salvo == null || !catalogo) {
            setPlayingMovie(base);
        } else if (catalogo.ids.has(salvo)) {
            setPlayingMovie({ ...base, versaoConfirmada: true });
        } else {
            const grupo = catalogo.lista.find(m => Number(m.stream_id) === Number(filme.id));
            setPlayingMovie({
                ...base,
                name: grupo?.name ?? filme.name,
                container: grupo?.container_extension ?? filme.container,
                streamId: Number(filme.id),
            });
        }
    };

    const playContinueItem = async (item: ContinueItem) => {
        if (esperandoSerieRef.current) return;
        if (item.kind === 'movie') {
            tocadoDaFileiraRef.current = chaveDoContinue(item);
            abrirFilme(item.progress);
        } else {
            setAvisoSerie('');
            const pedido = ++pedidoDaSerieRef.current;
            esperandoSerieRef.current = true;
            setAbrindoSerie(item.progress.seriesName);
            const { fila, aviso } = await montarFilaOuAviso(
                item.progress.seriesId,
                item.progress.seriesName,
                item.progress.poster,
                // Concluído: abre no próximo episódio, não no que já foi visto
                (item.progress.completed ? item.progress.proximo : undefined)?.season ?? item.progress.season,
                (item.progress.completed ? item.progress.proximo : undefined)?.episode ?? item.progress.episode
            );
            // Voltar (ou outra abertura) cancelou enquanto a lista vinha
            if (pedido !== pedidoDaSerieRef.current) return;
            esperandoSerieRef.current = false;
            setAbrindoSerie('');
            if (!fila) {
                setAvisoSerie(aviso);
                return;
            }
            // Assistir o episódio novo por aqui é vê-lo: o selo NOVOS EPS some
            // (como ao abrir a ficha). Se a lista ainda carrega, o laço da carga
            // lê episodiosVistosRef e marca quando ela chegar
            const sid = item.progress.seriesId;
            episodiosVistosRef.current.add(sid);
            setEpisodiosVistos(prev => new Set(prev).add(sid));
            const daLista = newEpisodesList.find(x => String(x.series_id) === sid)
                ?? recentSeries.find(x => String(x.series_id) === sid);
            const modificada = serieModificadaRef.current.get(sid) ?? (daLista ? daLista.last_modified || '0' : undefined);
            if (modificada !== undefined) newEpisodes.markSeenAvancando(sid, modificada);
            tocadoDaFileiraRef.current = chaveDoContinue(item);
            setSeriesQueue(fila);
        }
    };

    const handleNavigate = (direction: 'up' | 'down' | 'left' | 'right') => {
        // Esperando a série abrir só o Voltar vale: ← abriria o menu lateral
        // e, quando o player surgisse, as setas mexeriam nos dois
        if (esperandoSerieRef.current) return;
        onCancelExit(); // mexeu no controle: não estava saindo
        if (direction === 'up') {
            setFoco({ secao: sections[Math.max(0, focusedSection - 1)].id, item: 0 });
        } else if (direction === 'down') {
            setFoco({ secao: sections[Math.min(sections.length - 1, focusedSection + 1)].id, item: 0 });
        } else if (direction === 'left') {
            if (focusedItem === 0) {
                // At first item - move focus to Sidebar
                setFocusZone('sidebar');
            } else {
                setFoco({ secao: focusedSectionId, item: focusedItem - 1 });
            }
        } else if (direction === 'right') {
            const maxItems = sections[focusedSection]?.items || 0;
            setFoco({ secao: focusedSectionId, item: Math.min(maxItems - 1, focusedItem + 1) });
        }
    };

    const handleEnter = () => {
        if (esperandoSerieRef.current) return;
        const section = sections.find(s => s.id === focusedSectionId) || sections[0];
        if (section?.id === 'stats') {
            const card = statCards[focusedItem];
            if (card) onNavigate?.(card.id);
        } else if (section?.id === 'continue') {
            const item = continueItems[focusedItem];
            if (item) void playContinueItem(item);
        } else if (section?.id === 'top10') {
            const item = topItems[focusedItem];
            if (item) openDetail(item);
        } else if (section?.id === 'newepisodes') {
            const s = newEpisodesList[focusedItem];
            if (s) openDetail(s);
        } else if (section?.id === 'quick') {
            const atalho = quickItems[focusedItem];
            if (atalho?.id === 'roulette') surpriseMe();
            else if (atalho) onNavigate?.(atalho.id);
        } else if (section?.id === 'movies') {
            const item = recentMovies[focusedItem];
            if (item) openDetail(item);
        } else if (section?.id === 'seed') {
            const item = seedRow?.itens[focusedItem];
            if (item) openDetail(item);
        } else if (section?.id === 'recommendations') {
            const item = recommendations[focusedItem];
            if (item) openDetail(item);
        } else if (section?.id === 'series') {
            const item = recentSeries[focusedItem];
            if (item) openDetail(item);
        }
    };

    // Aviso de validade da lista (item 68). Adiável: 🔴 some por 24h — a Home
    // é a primeira tela do app e um aviso que não some vira ruído permanente.
    // Conta bloqueada, ou 'Expired' sem data/com data futura, conta como vencida (-1)
    const [expiryWarning, setExpiryWarning] = useState<number | null>(() => {
        if (!accountService.shouldWarnExpiry()) return null;
        const dias = accountService.daysUntilExpiry();
        const situacao = accountService.situacao();
        if (situacao === 'vencida' || situacao === 'bloqueada') return dias !== null && dias < 0 ? dias : -1;
        return dias;
    });
    const [contaBloqueada] = useState(() => accountService.situacao() === 'bloqueada');

    // Only enable navigation when content is focused and no player is open
    useTVNavigation({
        onNavigate: handleNavigate,
        onEnter: handleEnter,
        onAction: (action) => {
            if (action !== 'red' || esperandoSerieRef.current) return;
            // Os dois avisos podem aparecer JUNTOS (a validade vem do login
            // anterior, a falha de rede é deste mount). O 🔴 adia o de
            // validade primeiro — recarregar a página descartaria o adiamento
            // e o usuário veria o mesmo aviso de novo logo em seguida.
            if (expiryWarning !== null) {
                accountService.snoozeExpiry();
                setExpiryWarning(null);
                return;
            }
            if (loadError) {
                escolhaDePerfil.recarregar();
                return;
            }
            // Só quando nenhum aviso reclama o 🔴 — a dica na tela é sempre
            // a de quem vai atender a tecla
            if (sections[focusedSection]?.id === 'continue') tirarDaFileira();
        },
        onBack: () => {
            // Na espera, Voltar cancela a abertura em vez de pedir para sair
            if (esperandoSerieRef.current) cancelarAberturaDaSerie();
            else onRequestExit();
        },
        enabled: focusZone === 'content' && !detailItem && !playingMovie && !seriesQueue,
    });

    // Rola UMA vez por mudança de foco. Na troca de fileira, o card focado vai
    // para o meio da tela (o título da fileira e a dica 🔴 ficam à vista); dentro
    // da mesma fileira só a horizontal acompanha (←/→), sem mexer na vertical.
    // Dois efeitos (centro suave + 'nearest' instantâneo) se anulavam: o 2º
    // cancelava a rolagem suave e o card parava colado no topo ou na base.
    const secaoRoladaRef = useRef<string | null>(null);
    useEffect(() => {
        const secao = document.getElementById(`home-${focusedSectionId}`);
        const fileira = secao?.querySelector('.content-row');
        const card = fileira?.children[focusedItem] as HTMLElement | undefined;
        const trocouDeSecao = secaoRoladaRef.current !== focusedSectionId;
        secaoRoladaRef.current = focusedSectionId;
        if (trocouDeSecao) {
            (card ?? secao)?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
        } else {
            card?.scrollIntoView({ block: 'nearest', inline: 'center' });
        }
    }, [focusedSectionId, focusedItem]);

    // A carga por partes põe fileiras ACIMA do card focado: o foco segue o card
    // certo, mas a tela ficava parada e o realce saía de vista. Quando a lista de
    // seções muda, traz o card focado de volta (sem 'smooth', antes de pintar)
    const chaveSecoes = sections.map(s => s.id).join();
    const chaveAnterior = useRef(chaveSecoes);
    useLayoutEffect(() => {
        if (chaveAnterior.current === chaveSecoes) return;
        chaveAnterior.current = chaveSecoes;
        const secao = document.getElementById(`home-${focusedSectionId}`);
        // O realce é a classe tv-focused (fileiras e atalhos); a seção é o reserva
        const alvo = secao?.querySelector('.tv-focused') ?? secao;
        alvo?.scrollIntoView({ block: 'center', inline: 'center' });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [chaveSecoes]);

    // Helper to get cover image
    const getCover = (item: VODStream | Series) => {
        if ('stream_id' in item) {
            // VODStream - use stream_icon as primary
            return item.stream_icon || item.cover || '';
        }
        // Series - use cover
        return item.cover || '';
    };

    const getName = (item: VODStream | Series) => {
        return item.name;
    };

    const getId = (item: VODStream | Series) => {
        return 'stream_id' in item ? item.stream_id : item.series_id;
    };

    return (
        <div className="home-page">
            {/* Background decorations */}
            <div className="home-bg-decoration home-bg-decoration-1" />
            <div className="home-bg-decoration home-bg-decoration-2" />

            {/* Validade da lista (item 68) */}
            {expiryWarning !== null && (
                <div className={`home-expiry ${expiryWarning < 0 ? 'expired' : ''}`}>
                    <span className="home-expiry-text">
                        {contaBloqueada
                            ? t('home_expiry_blocked')
                            : expiryWarning < 0
                                ? t('home_expiry_expired')
                                : expiryWarning === 0
                                    ? t('home_expiry_today')
                                    : t(expiryWarning === 1 ? 'home_expiry_days_one' : 'home_expiry_days', { n: expiryWarning })}
                    </span>
                    <span className="home-expiry-hint">{t('home_expiry_snooze')}</span>
                </div>
            )}

            {/* Header — o relógio vive no próprio componente (T117): o tique
                do minuto não re-renderiza as fileiras */}
            <HomeHeader />

            {loadError && (
                <div className="home-load-error">
                    <span className="home-load-error-text">⚠️ {loadError}</span>
                    <span className="home-load-error-hint">
                        {expiryWarning !== null ? t('home_red_snooze') : t('home_red_retry')}
                    </span>
                </div>
            )}

            {/* Stats Cards */}
            {statCards.length > 0 && (
            <section id="home-stats" className="home-stats">
                {statCards.map((card, index) => (
                    <button
                        key={card.id}
                        className={`stat-card ${card.classe} ${noConteudo && focusedSection === sectionIndex('stats') && focusedItem === index ? 'tv-focused' : ''}`}
                        onClick={() => onNavigate?.(card.id)}
                    >
                        <div className="stat-icon">{card.icone}</div>
                        <div className="stat-value">{carregando[card.id] ? '...' : formatarNumero(card.total)}</div>
                        <div className="stat-label">{card.rotulo}</div>
                    </button>
                ))}
            </section>
            )}
            {!Object.values(carregando).some(Boolean) && <KidsSemCategoriaAviso tipo="todos" />}

            {/* Content Rows - Matching Original App */}
            <section className="home-content">
                {/* Continue Watching */}
                {continueItems.length > 0 && (
                    <div id="home-continue" className="content-section">
                        <h2 className="section-title">
                            {t('home_continue')}
                            {focusedSection === sectionIndex('continue') && expiryWarning === null && !loadError && (
                                <span className="section-hint">{t('home_remove_hint')}</span>
                            )}
                        </h2>
                        <div className="content-row">
                            {continueItems.map((item, index) => {
                                const isMovie = item.kind === 'movie';
                                const title = isMovie ? item.progress.name : item.progress.seriesName;
                                // Episódio concluído: o card aponta o PRÓXIMO, com a barra
                                // zerada (a de 95% diria "quase no fim" de um episódio novo)
                                const proximo = !isMovie && item.progress.completed ? item.progress.proximo : undefined;
                                const subtitle = isMovie
                                    ? null
                                    : proximo
                                        ? t('home_episode_next', { s: proximo.season, e: proximo.episode })
                                        : t('home_episode', { s: item.progress.season, e: item.progress.episode });
                                const pct = !proximo && item.progress.duration > 0
                                    ? Math.min(100, (item.progress.time / item.progress.duration) * 100)
                                    : 0;
                                const key = isMovie ? `m-${item.progress.id}` : `s-${item.progress.seriesId}`;
                                return (
                                    <button
                                        key={key}
                                        className={`content-card ${noConteudo && focusedSection === sectionIndex('continue') && focusedItem === index ? 'tv-focused' : ''}`}
                                        onClick={() => void playContinueItem(item)}
                                    >
                                        <div className="card-image card-image-poster">
                                            <CardCapa src={item.progress.poster || ''} alt={title} icon="🎬" />
                                            <div className="continue-progress">
                                                <div className="continue-progress-fill" style={{ width: `${pct}%` }} />
                                            </div>
                                        </div>
                                        <div className={subtitle ? 'card-title continue-serie' : 'card-title'}>
                                            {subtitle ? <span className="continue-nome">{title}</span> : title}
                                            {subtitle && (
                                                <span className="continue-episode">
                                                    <span className="continue-sep"> · </span>{subtitle}
                                                </span>
                                            )}
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                )}

                {/* Porque você assistiu X (item 27). A condição aqui é a MESMA
                    do array `sections`: seção que existe no DOM e não existe na
                    lista de foco vira uma fileira que o D-pad nunca alcança. */}
                {seedRow && (
                    <div id="home-seed" className="content-section">
                        <h2 className="section-title">{t('home_because', { name: seedRow.nome })}</h2>
                        <div className="content-row">
                            {seedRow.itens.map((item, index) => (
                                <button
                                    key={getId(item)}
                                    className={`content-card ${noConteudo && focusedSection === sectionIndex('seed') && focusedItem === index ? 'tv-focused' : ''}`}
                                    onClick={() => openDetail(item)}
                                >
                                    <div className="card-image card-image-poster">
                                        <CardCapa src={getCover(item)} alt={getName(item)} icon="🎬" />
                                    </div>
                                    <div className="card-title">{getName(item)}</div>
                                </button>
                            ))}
                        </div>
                    </div>
                )}

                {/* Top 10 (item 33) */}
                {topItems.length > 0 && (
                    <div id="home-top10" className="content-section">
                        <h2 className="section-title">{t('home_top10')}</h2>
                        <div className="content-row">
                            {topItems.map((item, index) => (
                                <button
                                    key={getId(item)}
                                    className={`content-card top10-card ${noConteudo && focusedSection === sectionIndex('top10') && focusedItem === index ? 'tv-focused' : ''}`}
                                    onClick={() => openDetail(item)}
                                >
                                    <span className="top10-rank">{index + 1}</span>
                                    <div className="card-image card-image-poster">
                                        <CardCapa src={getCover(item)} alt={getName(item)} icon="🎬" />
                                    </div>
                                    <div className="card-title">{getName(item)}</div>
                                </button>
                            ))}
                        </div>
                    </div>
                )}

                {/* Novos episódios de séries seguidas */}
                {newEpisodesList.length > 0 && (
                    <div id="home-newepisodes" className="content-section">
                        <h2 className="section-title">{t('home_new_episodes')}</h2>
                        <div className="content-row">
                            {newEpisodesList.map((s, index) => (
                                <button
                                    key={s.series_id}
                                    className={`content-card ${noConteudo && focusedSection === sectionIndex('newepisodes') && focusedItem === index ? 'tv-focused' : ''}`}
                                    onClick={() => openDetail(s)}
                                >
                                    <div className="card-image card-image-poster">
                                        <CardCapa src={s.cover} alt={s.name} icon="🍿" />
                                        {!episodiosVistos.has(String(s.series_id)) && comNovosEpisodios.has(String(s.series_id)) && <div className="new-episodes-badge">{t('home_new_eps_badge')}</div>}
                                    </div>
                                    <div className="card-title">{s.name}</div>
                                </button>
                            ))}
                        </div>
                    </div>
                )}

                {/* Recommendations — condicional IGUAL ao array `sections`.
                    Sem isto, uma playlist sem recomendações desenhava o título
                    "Recomendados Para Você" com uma fileira vazia embaixo. */}
                {recommendations.length > 0 && (
                <div id="home-recommendations" className="content-section">
                    <h2 className="section-title">{t('home_recommended')}</h2>
                    <div className="content-row">
                        {recommendations.map((item, index) => (
                            <button
                                key={getId(item)}
                                className={`content-card ${noConteudo && focusedSection === sectionIndex('recommendations') && focusedItem === index ? 'tv-focused' : ''}`}
                                onClick={() => openDetail(item)}
                            >
                                <div className="card-image card-image-poster">
                                    <CardCapa src={getCover(item)} alt={getName(item)} icon="🎬" />
                                </div>
                                <div className="card-title">{getName(item)}</div>
                            </button>
                        ))}
                    </div>
                </div>
                )}

                {/* Recent Series — condicional IGUAL ao array `sections` */}
                {recentSeries.length > 0 && (
                <div id="home-series" className="content-section">
                    <h2 className="section-title">{t('home_recent_series')}</h2>
                    <div className="content-row">
                        {recentSeries.map((series, index) => (
                            <button
                                key={series.series_id}
                                className={`content-card ${noConteudo && focusedSection === sectionIndex('series') && focusedItem === index ? 'tv-focused' : ''}`}
                                onClick={() => openDetail(series)}
                            >
                                <div className="card-image card-image-poster">
                                    <CardCapa src={series.cover} alt={series.name} icon="🍿" />
                                </div>
                                <div className="card-title">{series.name}</div>
                            </button>
                        ))}
                    </div>
                </div>

                )}

                {/* Recent Movies — condicional IGUAL ao array `sections` */}
                {recentMovies.length > 0 && (
                <div id="home-movies" className="content-section">
                    <h2 className="section-title">{t('home_recent_movies')}</h2>
                    <div className="content-row">
                        {recentMovies.map((movie, index) => (
                            <button
                                key={movie.stream_id}
                                className={`content-card ${noConteudo && focusedSection === sectionIndex('movies') && focusedItem === index ? 'tv-focused' : ''}`}
                                onClick={() => openDetail(movie)}
                            >
                                <div className="card-image card-image-poster">
                                    <CardCapa src={movie.stream_icon || movie.cover} alt={movie.name} icon="🎬" />
                                </div>
                                <div className="card-title">{movie.name}</div>
                            </button>
                        ))}
                    </div>
                </div>
                )}
            </section>

            {/* Quick Access */}
            <section id="home-quick" className="home-quick-access">
                <h2 className="section-title">{t('home_quick')}</h2>
                <div className="quick-grid">
                    {quickItems.map((atalho, index) => (
                        <button
                            key={atalho.id}
                            className={`quick-item ${noConteudo && focusedSection === sectionIndex('quick') && focusedItem === index ? 'tv-focused' : ''}`}
                            onClick={() => atalho.id === 'roulette' ? surpriseMe() : onNavigate?.(atalho.id)}
                        >
                            <span className="quick-icon">{atalho.icone}</span>
                            <span className="quick-label">{atalho.rotulo}</span>
                        </button>
                    ))}
                </div>
            </section>

            {/* Footer */}
            <footer className="home-footer">
                <span>NeoStream TV</span>
                <span>v1.0.0</span>
            </footer>

            {/* Continue Watching: Movie Player */}
            {detailItem && (
                <ContentDetailModal
                    isOpen={true}
                    onClose={() => setDetailItem(null)}
                    contentId={String('stream_id' in detailItem ? detailItem.stream_id : detailItem.series_id)}
                    contentType={'stream_id' in detailItem ? 'movie' : 'series'}
                    contentData={{
                        name: detailItem.name,
                        cover: 'stream_id' in detailItem
                            ? (detailItem.stream_icon || detailItem.cover || '')
                            : (detailItem.cover || ''),
                        plot: detailItem.plot,
                        genre: detailItem.genre,
                        rating: detailItem.rating,
                        release_date: detailItem.release_date,
                        container_extension: 'stream_id' in detailItem ? detailItem.container_extension : undefined,
                    }}
                    onPlay={(season, episode, ctx) => {
                        if ('stream_id' in detailItem) {
                            abrirFilme({
                                id: String(detailItem.stream_id),
                                name: detailItem.name,
                                poster: detailItem.stream_icon || detailItem.cover || '',
                                container: detailItem.container_extension,
                            });
                            setDetailItem(null);
                        } else {
                            return playSeriesFromDetail(detailItem, season, episode, ctx);
                        }
                    }}
                />
            )}

            {playingMovie && (
                <MoviePlayer
                    movieId={playingMovie.id}
                    title={playingMovie.name}
                    poster={playingMovie.poster}
                    container={playingMovie.container}
                    // Decidido no OK (abrirFilme): versão que sumiu do catálogo
                    // já vem trocada pelo grupo; confirmada, não cai por queda
                    streamId={playingMovie.streamId}
                    versaoConfirmada={playingMovie.versaoConfirmada}
                    onClose={() => {
                        setPlayingMovie(null);
                        refreshContinue();
                    }}
                />
            )}

            {/* T135: o card de série do Continuar Assistindo não achou o que tocar */}
            {avisoSerie && (
                <div className="home-aviso-serie" role="alert">⚠️ {avisoSerie}</div>
            )}
            {abrindoSerie && (
                <div className="home-aviso-serie" role="status">{t('home_opening', { name: abrindoSerie })}</div>
            )}

            {/* Continue Watching: Series Player */}
            {seriesQueue && (
                <SeriesQueuePlayer
                    queue={seriesQueue}
                    onClose={() => {
                        setSeriesQueue(null);
                        refreshContinue();
                    }}
                />
            )}
        </div>
    );
}
