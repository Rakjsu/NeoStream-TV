export const MODULOS_FORA: string[];
export function enxugarHls(codigo: string): string;
export function hlsEnxuto(): {
    name: string;
    apply: 'build';
    transform(codigo: string, id: string): { code: string; map: null } | null;
    buildEnd(erro?: Error): void;
};
