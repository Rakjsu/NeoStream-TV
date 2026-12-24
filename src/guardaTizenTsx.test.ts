// T038 — o guarda do Chromium 69 só lia .css; a metade da família que mora
// no TSX passava batida.
//
// Recurso que o motor da TV ignora compila, passa no lint, funciona no
// navegador do desenvolvimento e só some na TV. O scripts/check-tizen-css.mjs
// cobre o CSS e o eslint-plugin-compat cobre API de JS, mas atributo de HTML
// não tinha rede: sete `loading="lazy"` (Chrome 77; no 69 o atributo é
// descartado e a imagem baixa na hora) entraram, e dois ainda estavam lá (a
// foto do elenco na ficha e o logo do canal no guia).
//
// A regra mora no eslint.config.js. O teste roda o ESLint DE VERDADE, com a
// config do repositório, sobre código escrito aqui — como o `npm run lint`
// roda sobre o src/.

import { describe, it, expect } from 'vitest';
import { ESLint } from 'eslint';
import { join } from 'node:path';

const RAIZ = process.cwd();
const eslint = new ESLint({ cwd: RAIZ });

/**
 * Os achados da regra no `codigo`, como se ele fosse `arquivo`. Falha ALTO se
 * o código nem parsear: sem isto, um caso "não reprova" passaria vazio.
 */
async function achados(codigo: string, arquivo = 'src/components/Capa.tsx') {
    const [resultado] = await eslint.lintText(codigo, { filePath: join(RAIZ, arquivo) });
    const fatais = resultado.messages.filter(m => m.fatal);
    if (fatais.length > 0) throw new Error(`não parseou: ${fatais.map(m => m.message).join('; ')}`);
    return resultado.messages
        .filter(m => m.ruleId === 'no-restricted-syntax')
        .map(m => ({ linha: m.line, mensagem: m.message, severidade: m.severity }));
}

// O primeiro lintText carrega a config e o parser do TypeScript: na máquina
// carregada isso passa dos 5 s do padrão do vitest
describe('lint do Chromium 69 — atributo que a TV ignora, no TSX', { timeout: 30_000 }, () => {
    it('`loading="lazy"` num <img> reprova, na linha dele, apontando o IntersectionObserver', async () => {
        const codigo = [
            'export function Capa({ src }: { src: string }) {',
            '    return (',
            '        <img src={src} alt=""',
            '            loading="lazy" />',
            '    );',
            '}',
            '',
        ].join('\r\n');

        const r = await achados(codigo);

        expect(r).toHaveLength(1);
        // ERRO, não aviso: o `npm run lint` (eslint .) só sai vermelho com erro
        expect(r[0].severidade).toBe(2);
        expect(r[0].linha).toBe(4);
        expect(r[0].mensagem).toContain('loading="lazy" chegou no Chrome 77 e a TV roda 69');
        expect(r[0].mensagem).toContain('IntersectionObserver');
    });

    it.each([
        ['entre chaves', `export const Logo = () => <img alt="" loading={'lazy'} />;`],
        ['em template', 'export const Logo = () => <img alt="" loading={`lazy`} />;'],
        ['num ternário', `export const Logo = ({ r }: { r: boolean }) => <img alt="" loading={r ? 'eager' : 'lazy'} />;`],
        ['por setAttribute', `export function preparar(img: HTMLImageElement) { img.setAttribute('loading', 'lazy'); }`],
        ['pela propriedade', `export function preparar(img: HTMLImageElement) { img.loading = 'lazy'; }`],
        ['em objeto de props', `const props = { loading: 'lazy' } as const;\nexport const Logo = () => <img alt="" {...props} />;`],
        // As duas abaixo passavam por um leitor de comentários feito à mão
        // (`/*` numa regex e `//` num texto de JSX pareciam comentário e
        // escondiam o código): na árvore sintática não há o que confundir
        ['depois de uma regex com /*', `const SEP = /[/*]/;\nexport const Logo = () => <img alt="" loading="lazy" />;\nexport const partes = (t: string) => t.split(SEP);`],
        ['depois de uma URL no texto do JSX', `export const Logo = () => <p>veja em https://exemplo <img alt="" loading="lazy" /></p>;`],
    ])('a grafia %s também reprova', async (_grafia, codigo) => {
        expect(await achados(codigo)).toHaveLength(1);
    });

    it('comentário e texto que só CITAM o atributo não reprovam — nem `loading="eager"`, nem `decoding="async"`', async () => {
        const codigo = [
            'export function Ficha({ lento }: { lento: boolean }) {',
            '    // `loading="lazy"` é ignorado no Chromium 69',
            '    const html = \'<img loading="lazy">\';',
            '    return (',
            '        <div data-html={html}>',
            '            {/* Pôster só quando entra na janela (T031):',
            '                `loading="lazy"` não existe no Chromium 69 */}',
            '            <img decoding="async" src="a.jpg" alt="" loading="eager" />',
            '            <Carregando loading={lento} />',
            '            <span>loading="lazy"</span>',
            '        </div>',
            '    );',
            '}',
            'function Carregando({ loading }: { loading: boolean }) { return loading ? <i /> : null; }',
            '',
        ].join('\n');

        expect(await achados(codigo)).toEqual([]);
    });
});
