// Categorias do Kids (item 53): o adulto libera ou bloqueia categorias para um
// perfil Kids, por lista. Abre de Configurações > Controle parental, já depois
// do PIN quando existe. ↑↓ escolhe a categoria, OK alterna, ←→ troca de perfil
// Kids, Voltar fecha. A escolha é gravada pelo NOME da categoria.

import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../services/api';
import { profileService } from '../services/profileService';
import { parentalService, type EscolhasKids } from '../services/parentalService';
import { playlistService } from '../services/playlistService';
import {
    chaveDaCategoria, estadoDaCategoria, estaLiberada, isAdultCategoryName, liberadaPorPadrao, listaAtivaId, listaIdDe,
    type EstadoDaCategoria,
} from '../services/kidsFilter';
import { useTVNavigation, teclaAtualRepete } from '../hooks/useTVNavigation';
import { useFocusZone } from '../contexts/FocusContext';
import type { Category } from '../types';
import './KidsCategoriasEditor.css';

interface LinhaDeCategoria {
    /** Chave do Map: separa a categoria adulta da comum de mesmo nome ("🔞 FILMES" x "FILMES") */
    id: string;
    chave: string;
    nome: string;
    onde: string;
}

const LINHAS_VISIVEIS = 7;
const SEM_LINHAS: LinhaDeCategoria[] = [];

const ROTULO: Record<EstadoDaCategoria, string> = {
    adulta: '🔞 Adulta · sempre bloqueada',
    liberada: '✅ Liberada por você',
    bloqueada: '⛔ Bloqueada por você',
    'padrao-liberada': '✅ Liberada (infantil)',
    'padrao-bloqueada': '⛔ Bloqueada',
};

/** Junta as categorias de canais, filmes e séries numa lista só, pelo nome. */
function juntar(grupos: Array<{ onde: string; categorias: Category[] }>): LinhaDeCategoria[] {
    const porChave = new Map<string, { chave: string; nome: string; onde: string[] }>();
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
        .map(([id, v]) => ({ id, chave: v.chave, nome: v.nome, onde: v.onde.join(' · ') }))
        .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

const comoConjuntos = (e: EscolhasKids) => ({ liberadas: new Set(e.liberadas), bloqueadas: new Set(e.bloqueadas) });

export function KidsCategoriasEditor({ onClose }: { onClose: () => void }) {
    const perfisKids = useMemo(() => profileService.getAllProfiles().filter(p => p.isKids), []);
    const [perfilIndex, setPerfilIndex] = useState(() => {
        const ativo = profileService.getActiveProfile()?.id;
        return Math.max(0, perfisKids.findIndex(p => p.id === ativo));
    });
    const [linhas, setLinhas] = useState<LinhaDeCategoria[] | null>(null);
    // Quais pedidos falharam (Canais, Filmes, Séries): falha parcial não pode sumir sem aviso
    const [falhas, setFalhas] = useState<string[]>([]);
    const [foco, setFoco] = useState(0);
    const [aviso, setAviso] = useState('');
    // Sobe a cada gravação para reler as escolhas do armazenamento
    const [versao, setVersao] = useState(0);
    const listaId = listaAtivaId();
    const perfil = perfisKids[perfilIndex];
    // Como estavam as escolhas do perfil quando o editor abriu nele (por perfil e lista): um OK que
    // leva a categoria de volta ao que valia na abertura devolve também o que mexeu nas outras listas
    const aberturas = useRef(new Map<string, Record<string, EscolhasKids>>());
    const perfilId = perfil?.id;

    useEffect(() => {
        if (!perfilId) return;
        const chave = `${perfilId}|${listaId}`;
        if (aberturas.current.has(chave)) return;
        parentalService.registrarListaKids(perfilId, listaId);
        aberturas.current.set(chave, parentalService.getKidsTabela(perfilId));
    }, [perfilId, listaId]);

    useEffect(() => {
        let vivo = true;
        const quais: string[] = [];
        const ler = <T,>(onde: string, pedido: Promise<T[]>): Promise<T[]> =>
            pedido.catch(() => { quais.push(onde); return [] as T[]; });
        Promise.all([
            ler('Canais', api.getLiveCategories()), ler('Filmes', api.getVodCategories()), ler('Séries', api.getSeriesCategories()),
        ]).then(([canais, filmes, series]) => {
            if (!vivo) return;
            const juntas = juntar([
                { onde: 'Canais', categorias: canais },
                { onde: 'Filmes', categorias: filmes },
                { onde: 'Séries', categorias: series },
            ]);
            setLinhas(juntas);
            setFalhas(quais);
        });
        return () => { vivo = false; };
    }, []);

    const escolhas = useMemo(() => {
        void versao;
        return comoConjuntos(perfil ? parentalService.getKidsEscolhas(perfil.id, listaId) : { liberadas: [], bloqueadas: [] });
    }, [perfil, listaId, versao]);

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
                setAviso('Categoria adulta: o Kids nunca mostra.');
                return;
            }
            const liberar = !estaLiberada(estado);
            // Voltar ao que a regra de fábrica já faz apaga a escolha, a não ser que outra lista
            // bloqueie a categoria: aí a liberação precisa ficar escrita nesta, senão o botão não responde
            const outraBloqueia = parentalService.bloqueiosDeOutrasListas(perfil.id, listaId).includes(linha.chave);
            const alvo = liberar === liberadaPorPadrao(linha.nome) && !(liberar && outraBloqueia)
                ? 'padrao' : liberar ? 'liberar' : 'bloquear';
            if (parentalService.setKidsEscolha(perfil.id, listaId, linha.chave, alvo, playlistService.list().map(listaIdDe))) {
                const abertura = aberturas.current.get(`${perfil.id}|${listaId}`);
                if (abertura) {
                    const antes = estadoDaCategoria(linha.nome, comoConjuntos(parentalService.escolhasDe(abertura, listaId)));
                    const depois = estadoDaCategoria(linha.nome, comoConjuntos(parentalService.getKidsEscolhas(perfil.id, listaId)));
                    if (estaLiberada(antes) === estaLiberada(depois)) parentalService.restaurarKidsChave(perfil.id, linha.chave, abertura);
                }
                setAviso('');
                setVersao(v => v + 1);
            } else {
                setAviso('Não coube no armazenamento da TV. Tente de novo.');
            }
        },
        onBack: onClose,
    });

    // Janela de linhas ao redor do foco: lista de centenas não pode virar DOM de centenas
    const inicio = Math.max(0, Math.min(focoSeguro - 3, lista.length - LINHAS_VISIVEIS));
    const visiveis = lista.slice(inicio, inicio + LINHAS_VISIVEIS);

    return (
        <div className="kids-cats-overlay" role="dialog" aria-label="Categorias do Kids">
            <div className="kids-cats-painel">
                <h2 className="kids-cats-titulo">🧒 Categorias do Kids</h2>
                {perfisKids.length === 0 ? (
                    <p className="kids-cats-vazio">
                        Nenhum perfil Kids ainda. Crie um em Perfis para escolher o que ele pode ver.
                    </p>
                ) : (
                    <>
                        <p className="kids-cats-sub">
                            Perfil: <strong>{perfil.avatar} {perfil.name}</strong>
                            {perfisKids.length > 1 ? ' (← → troca)' : ''} · bloquear vale em todas as listas; liberar, só nesta
                        </p>
                        {linhas === null && <p className="kids-cats-vazio">Carregando categorias…</p>}
                        {semNada && falhas.length > 0 && (
                            <p className="kids-cats-vazio">
                                Não consegui ler as categorias desta lista. Confira a conexão e abra de novo.
                            </p>
                        )}
                        {linhas !== null && !(semNada && falhas.length > 0) && (
                            <>
                                {falhas.length > 0 && (
                                    <p className="kids-cats-aviso" role="status">
                                        Não consegui ler as categorias de {falhas.join(' e ')}. Feche e abra de novo.
                                    </p>
                                )}
                                <p className="kids-cats-sub">
                                    {lista.length === 0
                                        ? 'Esta lista não trouxe nenhuma categoria.'
                                        : `${liberadas} de ${lista.length} categorias liberadas${liberadas === 0 ? ' · nenhuma liberada para o Kids: libere as que quiser abaixo' : ''}`}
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
                                                <span className="kids-cats-onde">{linha.onde}</span>
                                                <span className="kids-cats-estado">{ROTULO[estado]}</span>
                                            </li>
                                        );
                                    })}
                                </ul>
                            </>
                        )}
                    </>
                )}
                {aviso && <p className="kids-cats-aviso" role="status">{aviso}</p>}
                <div className="kids-cats-dica">↑↓ Escolhe · OK Libera/bloqueia · Voltar Fecha</div>
            </div>
        </div>
    );
}
