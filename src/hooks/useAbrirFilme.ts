// Abrir filme de Favoritos / Minha Lista com a versão certa. Com versão salva
// é preciso conferir a lista do provedor (rede), então o pedido tem número:
// Voltar, fechar a ficha ou abrir outro título invalida o pedido, e a lista que
// chegar depois não abre player nenhum.
import { useCallback, useRef, useState } from 'react';
import { decidirVersaoDoFilme, precisaConferirVersao, type AberturaDoFilme } from '../services/versaoDoFilme';

interface ItemDoFilme { id: string; title: string; container?: string }

export function useAbrirFilme<T extends ItemDoFilme>(aoAbrir: (abertura: AberturaDoFilme & { item: T }) => void) {
    const pedidoRef = useRef(0);
    const [esperando, setEsperando] = useState('');

    const cancelar = useCallback(() => {
        pedidoRef.current++;
        setEsperando('');
    }, []);

    /** Devolve uma promessa só quando há espera (a ficha mostra "Abrindo..."). */
    const abrir = useCallback((item: T, vale?: () => boolean): Promise<null> | undefined => {
        const pedido = ++pedidoRef.current;
        // Sem versão salva não há o que conferir: abre na hora, sem esperar rede
        if (!precisaConferirVersao(item.id)) {
            setEsperando('');
            aoAbrir({ name: item.title, container: item.container, item });
            return undefined;
        }
        setEsperando(item.title);
        return decidirVersaoDoFilme(item.id, item.title, item.container).then(abertura => {
            if (pedido !== pedidoRef.current || (vale && !vale())) return null;
            setEsperando('');
            aoAbrir({ ...abertura, item });
            return null;
        });
    }, [aoAbrir]);

    return { abrir, cancelar, esperando };
}
