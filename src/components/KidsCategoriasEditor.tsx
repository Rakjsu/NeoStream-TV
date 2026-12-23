// Categorias do Kids (item 53): o adulto libera ou bloqueia categorias para um
// perfil Kids, por lista. Abre de Configurações > Controle parental, já depois
// do PIN quando existe. ↑↓ escolhe a categoria, OK alterna, ←→ troca de perfil
// Kids, Voltar fecha. A escolha é gravada pelo NOME da categoria.

import { useEffect, useMemo, useState } from 'react';
import { api } from '../services/api';
import { profileService } from '../services/profileService';
import { parentalService } from '../services/parentalService';
import {
    chaveDaCategoria, estadoDaCategoria, estaLiberada, liberadaPorPadrao, listaAtivaId,
    type EstadoDaCategoria,
} from '../services/kidsFilter';
import { useTVNavigation } from '../hooks/useTVNavigation';
import type { Category } from '../types';
import './KidsCategoriasEditor.css';

interface LinhaDeCategoria {
    chave: string;
    nome: string;
    onde: string;
}

const LINHAS_VISIVEIS = 7;

const ROTULO: Record<EstadoDaCategoria, string> = {
    adulta: '🔞 Adulta · sempre bloqueada',
    liberada: '✅ Liberada por você',
    bloqueada: '⛔ Bloqueada por você',
    'padrao-liberada': '✅ Liberada (infantil)',
    'padrao-bloqueada': '⛔ Bloqueada',
};

/** Junta as categorias de canais, filmes e séries numa lista só, pelo nome. */
function juntar(grupos: Array<{ onde: string; categorias: Category[] }>): LinhaDeCategoria[] {
    const porChave = new Map<string, { nome: string; onde: string[] }>();
    for (const { onde, categorias } of grupos) {
        for (const categoria of categorias) {
            const nome = (categoria.category_name || '').trim();
            const chave = chaveDaCategoria(nome);
            if (!chave) continue;
            const achada = porChave.get(chave);
            if (!achada) porChave.set(chave, { nome, onde: [onde] });
            else if (!achada.onde.includes(onde)) achada.onde.push(onde);
        }
    }
    return [...porChave.entries()]
        .map(([chave, v]) => ({ chave, nome: v.nome, onde: v.onde.join(' · ') }))
        .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

export function KidsCategoriasEditor({ onClose }: { onClose: () => void }) {
    const perfisKids = useMemo(() => profileService.getAllProfiles().filter(p => p.isKids), []);
    const [perfilIndex, setPerfilIndex] = useState(() => {
        const ativo = profileService.getActiveProfile()?.id;
        return Math.max(0, perfisKids.findIndex(p => p.id === ativo));
    });
    const [linhas, setLinhas] = useState<LinhaDeCategoria[] | null>(null);
    const [falhou, setFalhou] = useState(false);
    const [foco, setFoco] = useState(0);
    const [aviso, setAviso] = useState('');
    // Sobe a cada gravação para reler as escolhas do armazenamento
    const [versao, setVersao] = useState(0);
    const listaId = listaAtivaId();
    const perfil = perfisKids[perfilIndex];

    useEffect(() => {
        let vivo = true;
        const ler = <T,>(pedido: Promise<T[]>): Promise<T[]> => pedido.catch(() => [] as T[]);
        Promise.all([
            ler(api.getLiveCategories()), ler(api.getVodCategories()), ler(api.getSeriesCategories()),
        ]).then(([canais, filmes, series]) => {
            if (!vivo) return;
            const juntas = juntar([
                { onde: 'Canais', categorias: canais },
                { onde: 'Filmes', categorias: filmes },
                { onde: 'Séries', categorias: series },
            ]);
            setLinhas(juntas);
            setFalhou(juntas.length === 0);
        });
        return () => { vivo = false; };
    }, []);

    const escolhas = useMemo(() => {
        void versao;
        const g = perfil ? parentalService.getKidsEscolhas(perfil.id, listaId) : { liberadas: [], bloqueadas: [] };
        return { liberadas: new Set(g.liberadas), bloqueadas: new Set(g.bloqueadas) };
    }, [perfil, listaId, versao]);

    const lista = linhas ?? [];
    const focoSeguro = Math.min(foco, Math.max(0, lista.length - 1));
    const liberadas = lista.filter(l => estaLiberada(estadoDaCategoria(l.nome, escolhas))).length;

    useTVNavigation({
        onNavigate: (direcao) => {
            if (direcao === 'up') setFoco(Math.max(0, focoSeguro - 1));
            else if (direcao === 'down') setFoco(Math.min(lista.length - 1, focoSeguro + 1));
            else if (perfisKids.length > 1) {
                setPerfilIndex(prev => direcao === 'left'
                    ? Math.max(0, prev - 1)
                    : Math.min(perfisKids.length - 1, prev + 1));
            }
        },
        onPage: (direcao) => setFoco(direcao === 'up'
            ? Math.max(0, focoSeguro - LINHAS_VISIVEIS)
            : Math.min(lista.length - 1, focoSeguro + LINHAS_VISIVEIS)),
        onEnter: () => {
            const linha = lista[focoSeguro];
            if (!linha || !perfil) return;
            const estado = estadoDaCategoria(linha.nome, escolhas);
            if (estado === 'adulta') {
                setAviso('Categoria adulta: o Kids nunca mostra.');
                return;
            }
            const liberar = !estaLiberada(estado);
            // Voltar ao que a regra de fábrica já faz apaga a escolha
            const alvo = liberar === liberadaPorPadrao(linha.nome) ? 'padrao' : liberar ? 'liberar' : 'bloquear';
            if (parentalService.setKidsEscolha(perfil.id, listaId, linha.chave, alvo)) {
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
                            {perfisKids.length > 1 ? ' (← → troca)' : ''} · vale só para esta lista
                        </p>
                        {linhas === null && <p className="kids-cats-vazio">Carregando categorias…</p>}
                        {falhou && (
                            <p className="kids-cats-vazio">
                                Não consegui ler as categorias desta lista. Confira a conexão e abra de novo.
                            </p>
                        )}
                        {linhas !== null && !falhou && (
                            <>
                                <p className="kids-cats-sub">
                                    {liberadas} de {lista.length} categorias liberadas
                                    {liberadas === 0 ? ' · nenhuma foi reconhecida como infantil: libere as que quiser abaixo' : ''}
                                </p>
                                <ul className="kids-cats-lista">
                                    {visiveis.map((linha, i) => {
                                        const estado = estadoDaCategoria(linha.nome, escolhas);
                                        const focada = inicio + i === focoSeguro;
                                        return (
                                            <li
                                                key={linha.chave}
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
