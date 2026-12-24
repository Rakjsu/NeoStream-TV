// Categorias do Kids (item 53): o adulto libera ou bloqueia categorias para um
// perfil Kids (vale em todas as playlists). Abre de Configurações > Controle parental, já depois
// do PIN quando existe. ↑↓ escolhe a categoria, OK alterna, ←→ troca de perfil
// Kids, Voltar fecha. A escolha é gravada pelo NOME da categoria.

import { useEffect, useMemo, useState } from 'react';
import { api } from '../services/api';
import { profileService } from '../services/profileService';
import { parentalService } from '../services/parentalService';
import {
    chaveDaCategoria, estadoDaCategoria, estaLiberada, isAdultCategoryName, liberadaPorPadrao,
    type EstadoDaCategoria,
} from '../services/kidsFilter';
import { useTVNavigation, teclaAtualRepete } from '../hooks/useTVNavigation';
import { useFocusZone } from '../contexts/FocusContext';
import { useTranslation } from '../hooks/useTranslation';
import type { TranslationKey } from '../i18n';
import type { Category } from '../types';
import './KidsCategoriasEditor.css';

interface LinhaDeCategoria {
    /** Chave do Map: separa a categoria adulta da comum de mesmo nome ("🔞 FILMES" x "FILMES") */
    id: string;
    chave: string;
    nome: string;
    /** De onde veio (a frase sai na hora de mostrar, no idioma de então) */
    onde: Onde[];
}

type Onde = 'live' | 'vod' | 'series';
const ROTULO_ONDE: Record<Onde, TranslationKey> = { live: 'home_channels', vod: 'common_movies', series: 'common_series' };

const LINHAS_VISIVEIS = 7;
const SEM_LINHAS: LinhaDeCategoria[] = [];

const ROTULO: Record<EstadoDaCategoria, TranslationKey> = {
    adulta: 'kidscat_adulta',
    liberada: 'kidscat_liberada',
    bloqueada: 'kidscat_bloqueada',
    'padrao-liberada': 'kidscat_padrao_liberada',
    'padrao-bloqueada': 'kidscat_padrao_bloqueada',
};

/** Junta as categorias de canais, filmes e séries numa lista só, pelo nome. */
function juntar(grupos: Array<{ onde: Onde; categorias: Category[] }>): LinhaDeCategoria[] {
    const porChave = new Map<string, { chave: string; nome: string; onde: Onde[] }>();
    for (const { onde, categorias } of grupos) {
        for (const categoria of categorias) {
            const nome = (categoria.category_name || '').trim();
            const chave = chaveDaCategoria(nome);
            if (!chave) continue;
            // Adulta e comum com a mesma chave não se fundem: senão a comum some
            // dentro da adulta e o adulto não consegue liberá-la
            const id = `${isAdultCategoryName(nome) ? 'a' : 'n'}:${chave}`;
            const achada = porChave.get(id);
            if (!achada) porChave.set(id, { chave, nome, onde: [onde] });
            else if (!achada.onde.includes(onde)) achada.onde.push(onde);
        }
    }
    return [...porChave.entries()]
        .map(([id, v]) => ({ id, chave: v.chave, nome: v.nome, onde: v.onde }))
        .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

export function KidsCategoriasEditor({ onClose }: { onClose: () => void }) {
    const { t } = useTranslation();
    const perfisKids = useMemo(() => profileService.getAllProfiles().filter(p => p.isKids), []);
    const [perfilIndex, setPerfilIndex] = useState(() => {
        const ativo = profileService.getActiveProfile()?.id;
        return Math.max(0, perfisKids.findIndex(p => p.id === ativo));
    });
    const [linhas, setLinhas] = useState<LinhaDeCategoria[] | null>(null);
    // Quais pedidos falharam (Canais, Filmes, Séries): falha parcial não pode sumir sem aviso
    const [falhas, setFalhas] = useState<Onde[]>([]);
    const [foco, setFoco] = useState(0);
    // A chave do aviso (não a frase): trocar o idioma com o aviso na tela traduz o aviso
    const [aviso, setAviso] = useState<TranslationKey | ''>('');
    // Sobe a cada gravação para reler as escolhas do armazenamento
    const [versao, setVersao] = useState(0);
    const perfil = perfisKids[perfilIndex];

    useEffect(() => {
        let vivo = true;
        const quais: Onde[] = [];
        const ler = <T,>(onde: Onde, pedido: Promise<T[]>): Promise<T[]> =>
            pedido.catch(() => { quais.push(onde); return [] as T[]; });
        Promise.all([
            ler('live', api.getLiveCategories()), ler('vod', api.getVodCategories()), ler('series', api.getSeriesCategories()),
        ]).then(([canais, filmes, series]) => {
            if (!vivo) return;
            const juntas = juntar([
                { onde: 'live', categorias: canais },
                { onde: 'vod', categorias: filmes },
                { onde: 'series', categorias: series },
            ]);
            setLinhas(juntas);
            setFalhas(quais);
        });
        return () => { vivo = false; };
    }, []);

    const escolhas = useMemo(() => {
        void versao;
        const g = perfil ? parentalService.getKidsEscolhas(perfil.id) : { liberadas: [], bloqueadas: [] };
        return { liberadas: new Set(g.liberadas), bloqueadas: new Set(g.bloqueadas) };
    }, [perfil, versao]);

    const lista = linhas ?? SEM_LINHAS;
    const semNada = linhas !== null && linhas.length === 0;
    const focoSeguro = Math.max(0, Math.min(foco, lista.length - 1));
    // Uma vez por mudança de lista ou de escolha: mover o foco não refaz as regex
    const estados = useMemo(() => lista.map(l => estadoDaCategoria(l.nome, escolhas)), [lista, escolhas]);
    const liberadas = useMemo(() => estados.filter(estaLiberada).length, [estados]);
    // O aviso de lembrete assume a zona 'overlay': o OK dele não pode mexer aqui por baixo
    const { focusZone } = useFocusZone();

    useTVNavigation({
        enabled: focusZone !== 'overlay',
        onNavigate: (direcao) => {
            if (direcao === 'up') setFoco(Math.max(0, focoSeguro - 1));
            else if (direcao === 'down') setFoco(Math.max(0, Math.min(lista.length - 1, focoSeguro + 1)));
            else if (perfisKids.length > 1) {
                setPerfilIndex(prev => direcao === 'left'
                    ? Math.max(0, prev - 1)
                    : Math.min(perfisKids.length - 1, prev + 1));
            }
        },
        onPage: (direcao) => setFoco(direcao === 'up'
            ? Math.max(0, focoSeguro - LINHAS_VISIVEIS)
            : Math.max(0, Math.min(lista.length - 1, focoSeguro + LINHAS_VISIVEIS))),
        onEnter: () => {
            // OK segurado (inclusive o que abriu o editor) não alterna permissão
            if (teclaAtualRepete()) return;
            const linha = lista[focoSeguro];
            if (!linha || !perfil) return;
            const estado = estados[focoSeguro];
            if (estado === 'adulta') {
                setAviso('kidscat_adulta_aviso');
                return;
            }
            const liberar = !estaLiberada(estado);
            // Voltar ao que a regra de fábrica já faz apaga a escolha
            const alvo = liberar === liberadaPorPadrao(linha.nome) ? 'padrao' : liberar ? 'liberar' : 'bloquear';
            if (parentalService.setKidsEscolha(perfil.id, linha.chave, alvo)) {
                setAviso('');
                setVersao(v => v + 1);
            } else {
                setAviso('kidscat_sem_espaco');
            }
        },
        onBack: onClose,
    });

    // Janela de linhas ao redor do foco: lista de centenas não pode virar DOM de centenas
    const inicio = Math.max(0, Math.min(focoSeguro - 3, lista.length - LINHAS_VISIVEIS));
    const visiveis = lista.slice(inicio, inicio + LINHAS_VISIVEIS);

    return (
        <div className="kids-cats-overlay" role="dialog" aria-label={t('kidscat_title')}>
            <div className="kids-cats-painel">
                <h2 className="kids-cats-titulo">🧒 {t('kidscat_title')}</h2>
                {perfisKids.length === 0 ? (
                    <p className="kids-cats-vazio">
                        {t('kidscat_sem_perfil')}
                    </p>
                ) : (
                    <>
                        <p className="kids-cats-sub">
                            {t('kidscat_perfil')} <strong>{perfil.avatar} {perfil.name}</strong>
                            {perfisKids.length > 1 ? t('kidscat_troca') : ''}{t('kidscat_todas')}
                        </p>
                        {linhas === null && <p className="kids-cats-vazio">{t('kidscat_carregando')}</p>}
                        {semNada && falhas.length > 0 && (
                            <p className="kids-cats-vazio">
                                {t('kidscat_falha_total')}
                            </p>
                        )}
                        {linhas !== null && !(semNada && falhas.length > 0) && (
                            <>
                                {falhas.length > 0 && (
                                    <p className="kids-cats-aviso" role="status">
                                        {t('kidscat_falha_parcial', { onde: falhas.map(f => t(ROTULO_ONDE[f])).join(t('kidscat_e')) })}
                                    </p>
                                )}
                                <p className="kids-cats-sub">
                                    {lista.length === 0
                                        ? t('kidscat_vazia')
                                        : `${t(lista.length === 1 ? 'kidscat_contagem_one' : 'kidscat_contagem', { n: liberadas, total: lista.length })}${liberadas === 0 ? t('kidscat_nenhuma') : ''}`}
                                </p>
                                <ul className="kids-cats-lista">
                                    {visiveis.map((linha, i) => {
                                        const estado = estados[inicio + i];
                                        const focada = inicio + i === focoSeguro;
                                        return (
                                            <li
                                                key={linha.id}
                                                className={`kids-cats-linha ${focada ? 'focused' : ''} ${estaLiberada(estado) ? 'liberada' : 'bloqueada'}`}
                                            >
                                                <span className="kids-cats-nome">{linha.nome}</span>
                                                <span className="kids-cats-onde">{linha.onde.map(o => t(ROTULO_ONDE[o])).join(' · ')}</span>
                                                <span className="kids-cats-estado">{t(ROTULO[estado])}</span>
                                            </li>
                                        );
                                    })}
                                </ul>
                            </>
                        )}
                    </>
                )}
                {aviso && <p className="kids-cats-aviso" role="status">{t(aviso)}</p>}
                <div className="kids-cats-dica">{t('kidscat_dica')}</div>
            </div>
        </div>
    );
}
