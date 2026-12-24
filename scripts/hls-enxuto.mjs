/**
 * Tira do pacote três módulos do hls.js que o app não usa: DRM (EME),
 * telemetria CMCD e anúncios (interstitials). São ~86 KB que a TV lia e
 * compilava a cada abertura.
 *
 * O hls.js só chega a eles por estas linhas da configuração padrão, e trata
 * `undefined` ali como "recurso desligado"; sem a referência, o Rollup descarta
 * o código. Áudio alternativo, legendas, AES-128 e troca de servidor (content
 * steering) FICAM.
 *
 * Se uma versão nova do hls.js mudar essas linhas, o build falha aqui em vez de
 * engordar calado.
 */
export const MODULOS_FORA = ['emeController', 'cmcdController', 'interstitialsController'];

const ARQUIVO = /[\\/]hls\.js[\\/]dist[\\/]hls\.mjs$/;

/** Devolve o código com os módulos desligados; lança se não reconhecer o arquivo. */
export function enxugarHls(codigo) {
    let saida = codigo;
    for (const modulo of MODULOS_FORA) {
        const linha = new RegExp(`^(\\s*${modulo}:\\s*)[A-Za-z]+Controller(\\s*,?\\s*)$`, 'gm');
        const achadas = saida.match(linha) || [];
        if (achadas.length !== 1) {
            throw new Error(
                `hls-enxuto: esperava 1 linha "${modulo}: ...Controller" no hls.js e achei ${achadas.length}. `
                + 'A versão do hls.js mudou: confira a configuração padrão dela em dist/hls.mjs.'
            );
        }
        saida = saida.replace(linha, '$1undefined$2');
    }
    // Atribuição solta na classe: sozinha, seguraria o DRM inteiro no pacote
    return saida.replace(/^EMEController\.CDMCleanupPromise = void 0;$/m, '');
}

/** Plugin do Vite: só no build (no `npm run dev` o hls.js vai inteiro). */
export function hlsEnxuto() {
    let aplicado = false;
    return {
        name: 'hls-enxuto',
        apply: 'build',
        transform(codigo, id) {
            if (!ARQUIVO.test(id.split('?')[0])) return null;
            aplicado = true;
            return { code: enxugarHls(codigo), map: null };
        },
        buildEnd(erro) {
            if (!erro && !aplicado) {
                throw new Error('hls-enxuto: o build não passou por hls.js/dist/hls.mjs. O arquivo de entrada do hls.js mudou?');
            }
        },
    };
}
