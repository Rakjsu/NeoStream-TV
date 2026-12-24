// Colunas da grade de canais: o número mora AQUI e só aqui. O LiveTV.tsx o põe na
// grade como `--ns-colunas-grade` (o repeat() do LiveTV.css lê a variável) e o D-pad
// (↑↓, CH±) e a janela de cards contam por ele. Com o nome do canal em 18px, 6
// colunas deixavam ~190px de texto por card; 5 dão ~220px.
export const COLUNAS_DA_GRADE = 5;
