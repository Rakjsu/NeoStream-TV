// Que versão do filme tocar ao abrir de Favoritos ou Minha Lista (a Home e
// Filmes já decidem isto com o catálogo na mão). O ponto de retomada é da
// versão em que a pessoa parou; se o provedor tirou essa versão, o grupo
// continua existindo e é ele que toca, com o nome e o container DELE.
import { api } from './api';
import { progressService } from './progressService';

const ESPERA_MAXIMA_MS = 3000;

export interface AberturaDoFilme {
    name: string;
    container?: string;
    /** Versão a tocar quando já se sabe que a salva sumiu (= o id do grupo) */
    streamId?: number;
    /** A lista conferiu que a versão salva existe: falha dela não é "versão que sumiu" */
    versaoConfirmada?: boolean;
}

/** Só há o que conferir quando a pessoa parou numa versão específica. */
export function precisaConferirVersao(id: string): boolean {
    return progressService.getMovie(id)?.streamId != null;
}

export async function decidirVersaoDoFilme(id: string, name: string, container?: string): Promise<AberturaDoFilme> {
    const base = { name, container };
    const salvo = progressService.getMovie(id)?.streamId;
    // Sem versão salva não há o que conferir (e nada é baixado)
    if (salvo == null) return base;
    let lista;
    try {
        // Teto curto: o servidor pode levar até 30 s e a pessoa está olhando a tela
        lista = await Promise.race([
            api.getVODStreams(),
            new Promise<never>((_, rejeitar) => setTimeout(() => rejeitar(new Error('demorou')), ESPERA_MAXIMA_MS)),
        ]);
    } catch {
        // Sem a lista, o player decide sozinho pelo "não existe"
        return base;
    }
    if (!Array.isArray(lista)) return base;
    if (lista.some(m => Number(m.stream_id) === salvo)) return { ...base, versaoConfirmada: true };
    const grupo = lista.find(m => Number(m.stream_id) === Number(id));
    return {
        name: grupo?.name ?? name,
        container: grupo?.container_extension ?? container,
        streamId: Number(id),
    };
}
