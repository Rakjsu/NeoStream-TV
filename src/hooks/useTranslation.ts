import { useState, useEffect, useCallback } from 'react';
import { translations, metadadosDoIdioma, type Language, type TranslationKey } from '../i18n';
import { storage } from '../services/storage';

// Qualquer idioma registrado em translations vale; fallback pt
function idiomaSalvo(): Language {
    const { language } = storage.getSettings();
    return (language in translations ? language : 'pt') as Language;
}

// O <html lang> acompanha o idioma salvo: o leitor de tela da TV escolhe a voz por ele.
// Roda na carga do módulo e a cada troca, sem depender de tela montada.
function aplicarLangDoHtml(): void {
    document.documentElement.lang = metadadosDoIdioma[idiomaSalvo()].html;
}
if (typeof document !== 'undefined') {
    aplicarLangDoHtml();
    window.addEventListener('neostream-lang-change', aplicarLangDoHtml);
}

export function useTranslation() {
    // Lido já na primeira pintura: o storage é síncrono, e começar em 'pt' piscava português
    const [currentLang, setCurrentLang] = useState<Language>(idiomaSalvo);

    useEffect(() => {
        const fetchLanguage = () => setCurrentLang(idiomaSalvo());

        // Só este evento: o 'storage' nativo chega apenas a OUTROS documentos da mesma origem,
        // nunca ao que gravou (e o app é um documento só em file://)
        window.addEventListener('neostream-lang-change', fetchLanguage);

        return () => {
            window.removeEventListener('neostream-lang-change', fetchLanguage);
        };
    }, []);

    const t = useCallback((key: TranslationKey): string => {
        // Fallback to Portuguese key if missing in the selected language somehow
        return translations[currentLang][key] || translations['pt'][key] || key;
    }, [currentLang]);

    return { t, currentLang };
}
