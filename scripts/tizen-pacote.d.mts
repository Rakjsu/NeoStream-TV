export const DIAS_DE_AVISO: number;
export function validadeDoCertificado(
    xmlDaAssinatura: string,
    agora?: Date,
): { validoAte: Date; dias: number; estado: 'ok' | 'vencendo' | 'vencido' } | null;
export function avisoDeCertificado(
    validade: ReturnType<typeof validadeDoCertificado>,
): string | null;
export function avisoDoUltimoPacote(raiz: string, agora?: Date): string | null;
export function limparPacoteVelho(raiz: string): void;
