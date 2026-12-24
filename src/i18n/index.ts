import { pt } from './pt';
import { en } from './en';
import { es } from './es';

export const translations = {
    pt,
    en,
    es,
};

export type Language = keyof typeof translations;
export type TranslationKey = keyof typeof pt;

/**
 * Tudo que muda de um idioma para outro fora das frases: para acrescentar um
 * idioma novo, entra a tabela em `translations` e UMA entrada aqui (o tipo
 * Record obriga). `html` é o <html lang> que o leitor de tela da TV usa;
 * `tmdb` é o idioma pedido ao TMDB para sinopse e gêneros da ficha; `icone` e
 * `rotulo` são o botão da tela de escolha de idioma (a ordem é a das linhas);
 * `sigla` é o botão 🌐 do Login e `nome` a opção em Configurações.
 */
export const metadadosDoIdioma: Record<Language, { html: string; tmdb: string; icone: string; rotulo: TranslationKey; sigla: string; nome: string }> = {
    pt: { html: 'pt-BR', tmdb: 'pt-BR', icone: 'BR', rotulo: 'language_pt', sigla: 'PT-BR', nome: 'Português' },
    en: { html: 'en', tmdb: 'en-US', icone: 'US', rotulo: 'language_en', sigla: 'EN', nome: 'English' },
    es: { html: 'es', tmdb: 'es-ES', icone: 'ES', rotulo: 'language_es', sigla: 'ES', nome: 'Español' },
};

/** Idioma do aparelho (navigator.language) entre os que o app tem: vazio cai em português, desconhecido em inglês. */
export function idiomaDoAparelho(navegador: string | undefined | null): Language {
    const prefixo = (navegador || '').slice(0, 2).toLowerCase();
    if (!prefixo) return 'pt';
    return prefixo in translations ? prefixo as Language : 'en';
}
