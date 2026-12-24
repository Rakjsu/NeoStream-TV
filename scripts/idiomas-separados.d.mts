export function siglasSeparadas(pasta?: string): string[];
export function scriptDoIdioma(sigla: string, fonte: string): Promise<string>;
export function idiomasSeparados(): {
    name: string;
    enforce: 'pre';
    resolveId(origem: string, quemImporta?: string): string | null;
    generateBundle(this: { emitFile(arquivo: { type: 'asset'; fileName: string; source: string }): string }): Promise<void>;
};
