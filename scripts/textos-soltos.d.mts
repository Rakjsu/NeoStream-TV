export interface TextoSolto { arquivo: string; linha: number; texto: string }
export function textosSoltosDe(codigo: string, nome?: string): Array<{ linha: number; texto: string }>;
export function textosSoltos(raiz?: string): TextoSolto[];
