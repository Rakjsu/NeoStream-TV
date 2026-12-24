// O jsdom não resolve `var(--x)` em getComputedStyle: o box-shadow volta com o
// texto cru. Os testes que medem o anel de foco expandem as variáveis do :root
// de src/index.css com isto, para medir o que a TV desenha.
import { readFileSync } from 'node:fs';

let raiz: Record<string, string> | null = null;

function variaveisDoRoot(): Record<string, string> {
    if (raiz) return raiz;
    const css = readFileSync('src/index.css', 'utf8');
    const bloco = /:root\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
    raiz = {};
    for (const m of bloco.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) raiz[m[1]] = m[2].trim();
    return raiz;
}

/** Troca cada `var(--nome)` pelo valor declarado em :root (repete: há var dentro de var). */
export function expandirVariaveis(valor: string): string {
    const vars = variaveisDoRoot();
    let atual = valor;
    for (let i = 0; i < 6 && /var\(--/.test(atual); i++) {
        atual = atual.replace(/var\((--[\w-]+)\)/g, (todo, nome: string) => vars[nome] ?? todo);
    }
    return atual;
}
