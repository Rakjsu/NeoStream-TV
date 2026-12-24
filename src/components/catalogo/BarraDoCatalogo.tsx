// Barra de botões do topo de Filmes e de Séries: ordenar, vistos, década... Os
// botões são ancorados por id (o de gênero é condicional; índice posicional com
// item condicional já mandou o foco pro botão errado) e `focadoId` diz qual
// tem o anel do D-pad (item 88: as duas páginas repetiam este bloco).

export interface BotaoDaBarra {
    id: string;
    texto: string;
    ativo: boolean;
    /** O title nunca aparece na TV: o nome e o estado vão no texto. */
    titulo: string;
    aoEscolher: () => void;
}

interface Props {
    botoes: BotaoDaBarra[];
    focadoId: string | null;
}

export function BarraDoCatalogo({ botoes, focadoId }: Props) {
    return (
        <div className="catalog-toolbar">
            {botoes.map(b => (
                <button
                    key={b.id}
                    className={`toolbar-btn ${b.ativo ? 'active' : ''} ${focadoId === b.id ? 'tv-focused' : ''}`}
                    onClick={b.aoEscolher}
                    title={b.titulo}
                >
                    {b.texto}
                </button>
            ))}
        </div>
    );
}
