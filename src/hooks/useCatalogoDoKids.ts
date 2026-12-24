// O que o perfil Kids enxerga no catálogo, para as telas de listas pessoais
// (Favoritos, Minha Lista, Continuar Assistindo). As listas são guardadas por
// perfil, mas podem ter ids de antes (a migração de escopo moveu listas do
// aparelho para o perfil que estava ativo): no Kids só vale o que existe no
// catálogo JÁ FILTRADO pelo adulto. Sem catálogo para conferir, não mostra nada.
import { useEffect, useState } from 'react';
import { kidsFilter } from '../services/kidsFilter';
import { loadSearchCatalog } from '../services/searchCatalog';

export type CatalogoDoKids =
    | { estado: 'livre' }
    | { estado: 'carregando' }
    | { estado: 'falhou' }
    | { estado: 'pronto'; filmes: Set<string>; series: Set<string>; canais: Set<string> };

export function useCatalogoDoKids(): CatalogoDoKids {
    // Preso à montagem, como o resto das telas: o perfil não muda debaixo delas
    const [kids] = useState(() => kidsFilter.isKidsActive());
    const [catalogo, setCatalogo] = useState<CatalogoDoKids>(kids ? { estado: 'carregando' } : { estado: 'livre' });
    useEffect(() => {
        if (!kids) return;
        let cancelado = false;
        loadSearchCatalog()
            .then(dados => {
                if (cancelado) return;
                setCatalogo({
                    estado: 'pronto',
                    filmes: dados.movieIds,
                    series: new Set(dados.series.map(s => String(s.series_id))),
                    canais: new Set(dados.channels.map(c => String(c.stream_id))),
                });
            })
            .catch(() => { if (!cancelado) setCatalogo({ estado: 'falhou' }); });
        return () => { cancelado = true; };
    }, [kids]);
    return catalogo;
}

/** Só o que o catálogo do Kids tem; fora do Kids, a lista inteira. */
export function soOQueOKidsEnxerga<T extends { id: string; type: string }>(itens: T[], catalogo: CatalogoDoKids): T[] {
    if (catalogo.estado === 'livre') return itens;
    if (catalogo.estado !== 'pronto') return [];
    return itens.filter(item => {
        const ids = item.type === 'movie' ? catalogo.filmes : item.type === 'series' ? catalogo.series : catalogo.canais;
        return ids.has(String(item.id));
    });
}
