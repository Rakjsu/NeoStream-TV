import { useState, useEffect, useCallback } from 'react';
import { getLanguage, idiomaNaTela, metadadosDoIdioma, traduzir, type Language, type TranslationKey, type TranslationVars } from '../i18n';

// O <html lang> acompanha o idioma na tela: o leitor de tela da TV escolhe a voz por ele.
// Roda na carga do módulo e a cada aviso de troca (o main.tsx avisa quando a tabela do
// boot chega), sem depender de tela montada.
function aplicarLangDoHtml(): void {
    document.documentElement.lang = metadadosDoIdioma[idiomaNaTela()].html;
}
if (typeof document !== 'undefined') {
    aplicarLangDoHtml();
    window.addEventListener('neostream-lang-change', aplicarLangDoHtml);
}

export function useTranslation() {
    // Lido já na primeira pintura: o storage é síncrono, e começar em 'pt' piscava português
    const [currentLang, setCurrentLang] = useState<Language>(getLanguage);

    useEffect(() => {
        const fetchLanguage = () => setCurrentLang(getLanguage());

        // Só este evento: o 'storage' nativo chega apenas a OUTROS documentos da mesma origem,
        // nunca ao que gravou (e o app é um documento só em file://)
        window.addEventListener('neostream-lang-change', fetchLanguage);

        return () => {
            window.removeEventListener('neostream-lang-change', fetchLanguage);
        };
    }, []);

    const t = useCallback((key: TranslationKey, vars?: TranslationVars): string => traduzir(currentLang, key, vars), [currentLang]);

    return { t, currentLang };
}
