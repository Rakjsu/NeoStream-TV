// Qual categoria está aberta: sem isto a grade filtrada não diz o que é (item 39).
// Fica no topo, entre o botão do menu e a busca. Em "Todos" não há título.

import './catalogo.css';

interface Props {
    nome: string;
    total: number;
    singular: string;
    plural: string;
}

export function TituloDaCategoria({ nome, total, singular, plural }: Props) {
    if (!nome) return null;
    return (
        <div className="categoria-titulo">
            {nome}
            {' · '}{total} {total === 1 ? singular : plural}
        </div>
    );
}
