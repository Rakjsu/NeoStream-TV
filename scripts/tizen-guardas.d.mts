export const ECMA_DA_TV: number;
export function erroDeSintaxe(codigo: string): { mensagem: string; linha?: number; coluna?: number } | null;
export function scriptsInline(html: string): { codigo: string; linhaInicial: number }[];
export function errosDeSintaxeDoPacote(
    pastaAssets: string,
    html: string,
): { lidos: number; erros: string[] };
export function diferencaDeBaseline(
    atual: Record<string, number>,
    baseline: Record<string, number>,
): string[];
