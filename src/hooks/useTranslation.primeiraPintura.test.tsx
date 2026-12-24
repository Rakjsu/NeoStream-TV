// @vitest-environment jsdom
//
// 🌐 Quem escolheu English via "Bem-vindo..." piscar em português a cada entrada na tela:
// o idioma só era lido no efeito, depois da primeira pintura. O teste captura o texto
// do PRIMEIRO render, antes de qualquer efeito.
import { describe, it, expect, beforeEach } from 'vitest';
import { renderToString } from 'react-dom/server';
import { storage } from '../services/storage';
import { useTranslation } from './useTranslation';

function Tela() {
    const { t } = useTranslation();
    return <p>{t('welcome_title')}</p>;
}

describe('useTranslation: idioma na primeira pintura', () => {
    beforeEach(() => localStorage.clear());

    it('com English salvo, o primeiro render já sai em inglês', () => {
        storage.saveSettings({ language: 'en' });
        expect(renderToString(<Tela />)).toContain('Welcome to NeoStream');
    });

    it('sem idioma salvo, segue em português', () => {
        expect(renderToString(<Tela />)).toContain('Bem-vindo');
    });
});
