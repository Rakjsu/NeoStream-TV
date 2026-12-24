// Acha texto em português cravado no código, fora das tabelas de src/i18n.
//
// Lê a árvore do TypeScript, não linhas: comentário nunca conta, e dá para saber
// se a frase está num JSX, num aria-label ou só num nome de classe. É a
// conferência de que a interface INTEIRA segue o idioma escolhido
// (src/i18n/textosSoltos.test.ts); sozinho: node scripts/textos-soltos.mjs [arquivo...]

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const FORA = /\.test\.tsx?$|\.d\.ts$|[\\/]i18n[\\/](pt|en|es|de)\.ts$|[\\/]testing[\\/]/;

/** Atributo de JSX que não é texto de tela. O que não está aqui conta. */
const ATRIBUTO_TECNICO = /^(className|id|key|type|role|src|href|style|viewBox|d|fill|stroke\w*|xmlns|name|rel|target|width|height|preload|crossOrigin|data-.*|aria-(live|hidden|modal|current|labelledby|describedby|controls|haspopup|orientation))$/;
/** Chamada cujo argumento é para quem desenvolve, ou é nome de evento/seletor/chave. */
const CHAMADA_TECNICA = /^(console\.\w+|t|tt|traduzir|require|import|\w*\.?(addEventListener|removeEventListener|dispatchEvent|querySelector|querySelectorAll|closest|matches|getItem|setItem|removeItem|createElement|getElementById|setAttribute|getAttribute|startsWith|endsWith|split|replace|test|registerKey))$/;

const ACENTO = /[áàâãéêíóôõúçÁÀÂÃÉÊÍÓÔÕÚÇ]/;
const PALAVRA = new RegExp('(^|[^\\p{L}_-])(' + [
    'abrir', 'agora', 'ainda', 'alto', 'apagar', 'aparelho', 'aperte', 'assistir', 'assistido', 'assistidos', 'atualizar', 'azul', 'buscar', 'canal', 'canais',
    'cancelar', 'carregando', 'cedo', 'conta', 'continuar', 'criar', 'dados', 'desligado', 'desligada', 'desligar', 'dias', 'digite', 'editar', 'entrar',
    'erro', 'escolha', 'escolher', 'excluir', 'faixa', 'falta', 'faltam', 'fechar', 'filme', 'filmes', 'foi', 'gravado', 'grade', 'hoje', 'hora', 'horas', 'inativo', 'itens', 'legenda',
    'lembrete', 'lembretes', 'letra', 'ligado', 'ligada', 'ligar', 'lista', 'listas', 'mais', 'menos', 'mostrar', 'mudar', 'nada', 'nenhum', 'nenhuma', 'normal', 'nota', 'nova', 'novo',
    'ocultar', 'ocultos', 'outro', 'outra', 'para', 'pausar', 'perfil', 'perfis', 'pessoa', 'provedor', 'pular', 'qualidade', 'qualquer', 'remover', 'restaurar', 'sair', 'salvar', 'salvo', 'seguinte',
    'segundos', 'sem', 'senha', 'servidor', 'sua', 'seu', 'teclado', 'tela', 'temporada', 'tentar', 'tirar', 'todas', 'todos', 'trocar', 'usuario', 'velocidade', 'verde', 'vermelho', 'voltar', 'volume',
].join('|') + ')(?![\\p{L}_-])', 'iu');
const LETRAS = /\p{L}{2,}/u;

function nomeDaChamada(no, fonte) {
    return no.expression.getText(fonte).replace(/\?\./g, '.').replace(/^(?:.*\.)?(console\.\w+)$/, '$1').replace(/^.*\.(?=\w+$)/, m => (m === 'console.' ? m : ''));
}

/** O literal está num lugar que ninguém lê na tela? */
function contextoTecnico(no, fonte) {
    for (let filho = no, pai = no.parent; pai; filho = pai, pai = pai.parent) {
        if (ts.isImportDeclaration(pai) || ts.isExportDeclaration(pai) || ts.isTypeNode(pai) || ts.isInterfaceDeclaration(pai) || ts.isTypeAliasDeclaration(pai)) return true;
        if (ts.isPropertyAssignment(pai) && pai.name === filho) return true;
        if (ts.isElementAccessExpression(pai) && pai.argumentExpression === filho) return true;
        if (ts.isCaseClause(pai) && pai.expression === filho) return true;
        if (ts.isBinaryExpression(pai) && /^[!=]==?$/.test(pai.operatorToken.getText(fonte))) return true;
        if (ts.isJsxAttribute(pai)) return ATRIBUTO_TECNICO.test(pai.name.getText(fonte));
        if (ts.isCallExpression(pai) && pai.expression !== filho && CHAMADA_TECNICA.test(nomeDaChamada(pai, fonte))) return true;
        // Uma função no caminho: dali para cima o contexto já é outro
        if (ts.isFunctionLike(pai) || ts.isBlock(pai) || ts.isJsxElement(pai)) return false;
    }
    return false;
}

/** Trechos suspeitos de um arquivo: [{ linha, texto }]. */
export function textosSoltosDe(codigo, nome = 'arquivo.tsx') {
    const fonte = ts.createSourceFile(nome, codigo, ts.ScriptTarget.Latest, true, nome.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const achados = [];
    const anotar = (no, texto) => achados.push({ linha: fonte.getLineAndCharacterOfPosition(no.getStart(fonte)).line + 1, texto: texto.replace(/\s+/g, ' ').trim() });
    const visitar = no => {
        if (ts.isJsxText(no)) {
            if (LETRAS.test(no.text)) anotar(no, no.text);
        } else if (ts.isStringLiteralLike(no) || ts.isTemplateHead(no) || ts.isTemplateMiddleOrTemplateTail(no)) {
            const emAtributo = ts.isJsxAttribute(no.parent) && !ATRIBUTO_TECNICO.test(no.parent.name.getText(fonte)) && /^(aria-label|title|alt|placeholder|aria-valuetext|aria-roledescription)$/.test(no.parent.name.getText(fonte));
            if ((emAtributo && LETRAS.test(no.text)) || ((ACENTO.test(no.text) || PALAVRA.test(no.text)) && !contextoTecnico(no, fonte))) anotar(no, no.text);
        }
        ts.forEachChild(no, visitar);
    };
    visitar(fonte);
    return achados;
}

function arquivos(pasta) {
    return readdirSync(pasta).flatMap(nome => {
        const completo = join(pasta, nome);
        if (statSync(completo).isDirectory()) return arquivos(completo);
        return /\.tsx?$/.test(nome) && !FORA.test(completo) ? [completo] : [];
    });
}

/** Todos os trechos suspeitos de src/, com o caminho a partir da raiz. */
export function textosSoltos(raiz = RAIZ) {
    return arquivos(join(raiz, 'src')).flatMap(caminho =>
        textosSoltosDe(readFileSync(caminho, 'utf8'), caminho).map(a => ({ arquivo: relative(raiz, caminho).replace(/\\/g, '/'), ...a })));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === join(process.argv[1])) {
    const filtros = process.argv.slice(2);
    const achados = textosSoltos().filter(a => filtros.length === 0 || filtros.some(f => a.arquivo.includes(f)));
    for (const a of achados) console.log(`${a.arquivo}:${a.linha}  ${a.texto}`);
    console.log(`${achados.length} trecho(s)`);
}
