import { carregarIdioma, idiomaCarregado, type Language } from '../i18n';
import { storage } from './storage';

let ultimoPedido = 0;

/**
 * Troca o idioma do app: traz a tabela e SÓ ENTÃO grava e avisa as telas, para
 * ninguém ver português no meio do caminho. Se a tabela não vier, a escolha vale
 * do mesmo jeito (o próximo boot tenta de novo) e o app segue em português.
 * Duas trocas seguidas: vale a última. `depois` roda com o idioma já aplicado.
 */
export function trocarIdioma(idioma: Language, depois?: () => void): void {
    const pedido = ++ultimoPedido;
    const aplicar = () => {
        if (pedido !== ultimoPedido) return;
        storage.saveSettings({ language: idioma });
        window.dispatchEvent(new Event('neostream-lang-change'));
        depois?.();
    };
    // Já na memória: aplica na mesma tecla
    if (idiomaCarregado(idioma)) aplicar();
    else carregarIdioma(idioma).then(aplicar, aplicar);
}
