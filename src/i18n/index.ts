import { pt } from './pt';
import { carregarTabela } from './carregarTabela';

export type Language = 'pt' | 'en' | 'es' | 'de';
export type TranslationKey = keyof typeof pt;
export type TranslationVars = Record<string, string | number>;
/** Tabela de um idioma: o Record obriga toda chave do português, e nenhuma a mais. */
export type Tabela = Record<TranslationKey, string>;

/**
 * Tudo que muda de um idioma para outro fora das frases: para acrescentar um
 * idioma novo, entra a tabela (arquivo `<sigla>.ts`), o `import()` dela em
 * carregarTabela.ts e UMA entrada aqui (o tipo Record obriga). `html` é o
 * <html lang> que o leitor de tela da TV usa; `tmdb` é o idioma pedido ao TMDB
 * para sinopse e gêneros da ficha; `locale` formata datas, horas e números;
 * `icone` e `rotulo` são o botão da tela de escolha de idioma (a ordem é a das
 * linhas) e `titulo` a frase dela, que aparece ANTES de a tabela do idioma
 * sugerido ser carregada; `sigla` é o botão 🌐 do Login e `nome` a opção em
 * Configurações.
 */
export const metadadosDoIdioma: Record<Language, {
    html: string; tmdb: string; locale: string; icone: string; rotulo: TranslationKey; titulo: string; sigla: string; nome: string;
}> = {
    pt: { html: 'pt-BR', tmdb: 'pt-BR', locale: 'pt-BR', icone: 'BR', rotulo: 'language_pt', titulo: 'Selecione seu idioma', sigla: 'PT-BR', nome: 'Português' },
    en: { html: 'en', tmdb: 'en-US', locale: 'en-GB', icone: 'US', rotulo: 'language_en', titulo: 'Select your language', sigla: 'EN', nome: 'English' },
    es: { html: 'es', tmdb: 'es-ES', locale: 'es-ES', icone: 'ES', rotulo: 'language_es', titulo: 'Selecciona tu idioma', sigla: 'ES', nome: 'Español' },
    de: { html: 'de', tmdb: 'de-DE', locale: 'de-DE', icone: 'DE', rotulo: 'language_de', titulo: 'Wählen Sie Ihre Sprache', sigla: 'DE', nome: 'Deutsch' },
};

export function ehIdioma(valor: unknown): valor is Language {
    return typeof valor === 'string' && Object.prototype.hasOwnProperty.call(metadadosDoIdioma, valor);
}

/** Idioma do aparelho (navigator.language) entre os que o app tem: vazio cai em português, desconhecido em inglês. */
export function idiomaDoAparelho(navegador: string | undefined | null): Language {
    const prefixo = (navegador || '').slice(0, 2).toLowerCase();
    if (!prefixo) return 'pt';
    return ehIdioma(prefixo) ? prefixo : 'en';
}

// O português vem no pacote: é o reserva de qualquer falha. Os outros idiomas
// são arquivos à parte, e a TV só lê o que foi escolhido (carregarTabela.ts).
const tabelas: Partial<Record<Language, Tabela>> = { pt };

export function registrarTabela(idioma: Language, tabela: Tabela): void {
    tabelas[idioma] = tabela;
}

export function idiomaCarregado(idioma: Language): boolean {
    return tabelas[idioma] !== undefined;
}

/** Traz a tabela do idioma. Rejeita se ela não vier: quem chama segue em português. */
export function carregarIdioma(idioma: Language): Promise<void> {
    if (idiomaCarregado(idioma) || idioma === 'pt') return Promise.resolve();
    return carregarTabela(idioma).then(tabela => registrarTabela(idioma, tabela));
}

// Lido direto do storage, sem importar services/storage: assim qualquer módulo
// (inclusive os que o storage importa) traduz sem criar ciclo de dependência.
// O texto cru é a chave do cache: uma grade inteira de cards não pode pagar um
// JSON.parse por palavra.
let cruLido: string | null | undefined;
let idiomaLido: Language = 'pt';

export function getLanguage(): Language {
    try {
        const cru = localStorage.getItem('neostream_settings');
        if (cru !== cruLido) {
            const lang: unknown = cru ? JSON.parse(cru).language : 'pt';
            idiomaLido = ehIdioma(lang) ? lang : 'pt';
            cruLido = cru;
        }
        return idiomaLido;
    } catch {
        return 'pt';
    }
}

/**
 * O idioma em que as frases SAEM de fato: o escolhido, ou o português se a
 * tabela dele não veio. Data, hora e a voz do leitor de tela seguem este, para
 * a tela não ficar metade num idioma e metade no outro.
 */
export function idiomaNaTela(): Language {
    const escolhido = getLanguage();
    return idiomaCarregado(escolhido) ? escolhido : 'pt';
}

/** Locale BCP-47 do idioma na tela, para toLocaleDateString, Intl e afins. */
export function getLocale(): string {
    return metadadosDoIdioma[idiomaNaTela()].locale;
}

/** A frase no idioma pedido, com os {marcadores} preenchidos. Sem a tabela, sai em português. */
export function traduzir(idioma: Language, key: TranslationKey, vars?: TranslationVars): string {
    const frase = tabelas[idioma]?.[key] || pt[key] || key;
    if (!vars) return frase;
    return frase.replace(/\{(\w+)\}/g, (marcador, nome) => (nome in vars ? String(vars[nome]) : marcador));
}

/**
 * Versão síncrona do useTranslation().t para código fora de componentes
 * (services, hooks utilitários, classes). Chamar na HORA de usar: guardada numa
 * constante de módulo, a frase fica presa ao idioma do boot. Componente React
 * usa o hook, que redesenha na troca de idioma.
 */
export function tt(key: TranslationKey, vars?: TranslationVars): string {
    return traduzir(getLanguage(), key, vars);
}
