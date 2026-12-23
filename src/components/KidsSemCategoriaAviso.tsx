// Perfil Kids numa lista em que NENHUMA categoria foi reconhecida como
// infantil: sem isto a grade ficava vazia e a criança (ou o adulto) achava que
// a lista estava quebrada. Mostra o porquê e onde o adulto libera.

import { useEffect, useState } from 'react';
import { api } from '../services/api';
import { kidsFilter } from '../services/kidsFilter';
import './KidsSemCategoriaAviso.css';

type Tipo = 'live' | 'vod' | 'series' | 'todos';

const DE_QUE: Record<Tipo, string> = {
    live: ' de canais',
    vod: ' de filmes',
    series: ' de séries',
    todos: '',
};

export function KidsSemCategoriaAviso({ tipo }: { tipo: Tipo }) {
    const [sem, setSem] = useState(false);

    useEffect(() => {
        if (!kidsFilter.isKidsActive()) return;
        let vivo = true;
        const pedidos = tipo === 'live' ? [api.getLiveCategories()]
            : tipo === 'vod' ? [api.getVodCategories()]
                : tipo === 'series' ? [api.getSeriesCategories()]
                    : [api.getLiveCategories(), api.getVodCategories(), api.getSeriesCategories()];
        Promise.all(pedidos)
            .then(listas => {
                if (!vivo) return;
                // Na Home só vale o aviso quando NENHUM tipo tem categoria liberada
                const comCategorias = listas.filter(categorias => categorias.length > 0);
                setSem(comCategorias.length > 0 && comCategorias.every(categorias => kidsFilter.nenhumaLiberada(categorias)));
            })
            .catch(() => { /* a própria tela já mostra o erro de rede */ });
        return () => { vivo = false; };
    }, [tipo]);

    if (!sem) return null;
    return (
        <div className="kids-sem-categoria" role="status">
            <strong>Nenhuma categoria infantil{DE_QUE[tipo]} foi encontrada nesta lista.</strong>
            <span className="kids-sem-categoria-dica">
                Um adulto libera categorias em Configurações › Controle parental › Categorias do Kids.
            </span>
        </div>
    );
}
