export const ECMA_DA_TV: number;
export const DIAS_DE_AVISO: number;
export function erroDeSintaxe(codigo: string): { mensagem: string; linha?: number; coluna?: number } | null;
export function scriptsInline(html: string): { codigo: string; linhaInicial: number }[];
export function validadeDoCertificado(
    xmlDaAssinatura: string,
    agora?: Date,
): { validoAte: Date; dias: number; estado: 'ok' | 'vencendo' | 'vencido' } | null;
export function avisoDeCertificado(
    validade: ReturnType<typeof validadeDoCertificado>,
): string | null;
export function diferencaDeBaseline(
    atual: Record<string, number>,
    baseline: Record<string, number>,
): string[];
