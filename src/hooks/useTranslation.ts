import { useState, useEffect, useCallback } from 'react';
import { translations, type Language, type TranslationKey } from '../i18n';
import { storage } from '../services/storage';

// Qualquer idioma registrado em translations vale; fallback pt
function idiomaSalvo(): Language {
    const { language } = storage.getSettings();
    return (language in translations ? language : 'pt') as Language;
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
