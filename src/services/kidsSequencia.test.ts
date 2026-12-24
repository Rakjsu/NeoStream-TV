// Sequências sorteadas (semente fixa) sobre o que protege a criança.
//
// O dono usa de 1 a 3 playlists, entra e sai de contas, troca o endereço do provedor, alterna
// entre o perfil adulto e o Kids, responde "Trazer?" com Sim, Não ou deixa pendente, oculta e
// mostra canais e categorias, bloqueia e libera categorias. Garantia, depois de CADA passo:
// o que os pais ocultaram ou bloquearam no Kids e não desfizeram nunca volta a aparecer para a criança.
//
// "Desfazer" tem o sentido do editor: o canal oculto volta quando os pais o mostram; a categoria
// bloqueada numa lista volta quando os pais a liberam NAQUELA lista (bloquear vale em todas as listas
// do perfil, liberar só na própria: liberar onde estava bloqueada não solta nas outras).

import { describe, it, expect } from 'vitest';
import { installFakeStorage } from '../testing/fakeStorage';
import { playlistService } from './playlistService';
import { storage } from './storage';
import { parentalService } from './parentalService';
import { hiddenChannels, hiddenCategories } from './liveExtras';
import { kidsFilter, listaAtivaId, listaIdDe } from './kidsFilter';
import {
    garantirDonoDosDados, aceitarHeranca, recusarHeranca, adiarHeranca, origensDaHeranca, devoOferecerHeranca,
} from './profileScope';
import type { Category } from '../types';

/** PRNG pequeno e determinístico (mulberry32) */
function sorteio(semente: number) {
    let t = semente >>> 0;
    const proximo = () => {
        t = (t + 0x6D2B79F5) >>> 0;
        let r = Math.imul(t ^ (t >>> 15), 1 | t);
        r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
        return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
    return {
        inteiro: (n: number) => Math.floor(proximo() * n),
        escolher: <T,>(itens: readonly T[]): T => itens[Math.floor(proximo() * itens.length)],
    };
}

const NOMES = ['Infantil', 'Desenhos', 'Filmes', 'Esportes', 'Noticias'];
const CHAVES = NOMES.map(n => n.toLowerCase());
const CATEGORIAS: Category[] = NOMES.map((nome, i) => ({ category_id: String(i + 1), category_name: nome, parent_id: 0 })) as Category[];
const CANAIS = [10, 11, 12, 13];
const CATEGORIAS_OCULTAS = ['5', '6', '7'];

const liberadaDeFabrica = (chave: string) => chave === 'infantil' || chave === 'desenhos';

interface EscolhasDoModelo { lib: Set<string>; blo: Set<string> }

function perfilAtivo(id: 'default' | 'kid') {
    localStorage.setItem('neostream_tv_profiles', JSON.stringify({
        profiles: [
            { id: 'default', name: 'Pais', avatar: '👤', createdAt: '', lastUsed: '' },
            { id: 'kid', name: 'Kid', avatar: '🧒', isKids: true, createdAt: '', lastUsed: '' },
        ],
        activeProfileId: id,
    }));
}

function rodar(semente: number, passos: number) {
    installFakeStorage();
    const { inteiro, escolher } = sorteio(semente);
    const quantas = 1 + inteiro(3);
    const hosts = Array.from({ length: quantas }, (_, i) => `prov${i}.tv`);
    let novos = 0;
    let perfil: 'default' | 'kid' = 'default';
    perfilAtivo(perfil);

    // O que os pais fizeram no Kids, por lista (chave do modelo: servidor + usuário) e em canais/categorias
    const listas = new Map<string, EscolhasDoModelo>();
    const idsReais = new Map<string, string>();
    const canais = new Set<number>();
    const categoriasOcultas = new Set<string>();
    let ativa: string | null = null; // chave do modelo da lista ativa
    const naTabela = new Set<string>(); // listas que já têm linha na tabela de categorias do Kids

    const modelo = (chave: string): EscolhasDoModelo => {
        let m = listas.get(chave);
        if (!m) { m = { lib: new Set(), blo: new Set() }; listas.set(chave, m); }
        return m;
    };

    const entrar = (host: string, usuario: string) => {
        garantirDonoDosDados();
        const c = { url: `http://${host}:8080`, username: usuario, password: 'p' };
        storage.saveCredentials(c);
        playlistService.registerFromLogin(c);
        garantirDonoDosDados();
        ativa = `${host}|${usuario}`;
        idsReais.set(ativa, listaAtivaId());
    };

    const conferir = (passo: string) => {
        // Ocultos do Kids: o que está guardado é o que os pais fizeram, qualquer que seja o provedor ativo
        const guardadoCanais = JSON.parse(localStorage.getItem('neostream_hidden_channels__p_kid') || '[]') as number[];
        const guardadoCats = JSON.parse(localStorage.getItem('neostream_hidden_categories__p_kid') || '[]') as string[];
        expect(new Set(guardadoCanais), `${passo}: canais ocultos do Kids`).toEqual(canais);
        expect(new Set(guardadoCats), `${passo}: categorias ocultas do Kids`).toEqual(categoriasOcultas);
        // Nada do Kids vira chave de provedor, e a tabela de categorias nunca leva marca de provedor
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i) as string;
            expect(/^neostream_hidden_.*__p_kid__v_/.test(k), `${passo}: ${k}`).toBe(false);
        }
        const tabela = JSON.parse(localStorage.getItem('neostream_kids_categorias') || '{}') as Record<string, Record<string, unknown>>;
        for (const porLista of Object.values(tabela)) {
            for (const id of Object.keys(porLista)) expect(id.startsWith('prov-'), `${passo}: ${id}`).toBe(false);
        }

        // Lido pelo app com o perfil Kids ativo
        if (perfil === 'kid') {
            expect(new Set(hiddenChannels.get()), `${passo}: hiddenChannels`).toEqual(canais);
            expect(new Set(hiddenCategories.get()), `${passo}: hiddenCategories`).toEqual(categoriasOcultas);
        }

        // Categorias, em toda lista já visitada: bloqueio de qualquer lista vale, menos o que esta liberou
        const bloqueadasEmAlgumaLista = new Set<string>();
        listas.forEach(m => m.blo.forEach(c => bloqueadasEmAlgumaLista.add(c)));
        listas.forEach((m, chave) => {
            const real = idsReais.get(chave);
            if (!real) return;
            const e = parentalService.getKidsEscolhas('kid', real);
            for (const c of CHAVES) {
                const bloqueada = bloqueadasEmAlgumaLista.has(c) && !m.lib.has(c);
                const permitida = m.lib.has(c) || (liberadaDeFabrica(c) && !bloqueada);
                const estaNoFiltro = !e.bloqueadas.includes(c) && (e.liberadas.includes(c) || liberadaDeFabrica(c));
                expect(estaNoFiltro, `${passo}: ${c} em ${chave}`).toBe(permitida);
            }
        });
        // Pelo filtro do app, na lista ativa
        if (perfil === 'kid' && ativa) {
            const m = modelo(ativa);
            const permitidas = kidsFilter.getAllowedCategoryIds(CATEGORIAS);
            for (const [i, c] of CHAVES.entries()) {
                const bloqueada = bloqueadasEmAlgumaLista.has(c) && !m.lib.has(c);
                const permitida = m.lib.has(c) || (liberadaDeFabrica(c) && !bloqueada);
                expect(permitidas.has(String(i + 1)), `${passo}: filtro ${c}`).toBe(permitida);
            }
        }
    };

    entrar(hosts[0], 'u1');
    for (let n = 0; n < passos; n++) {
        const acao = escolher([
            'entrar', 'entrar', 'trocar-lista', 'novo-endereco', 'sair', 'perfil', 'perfil', 'favorito',
            'ocultar', 'ocultar', 'bloquear', 'bloquear', 'liberar', 'padrao', 'resposta',
        ] as const);
        let passo = `semente ${semente} passo ${n} ${acao}`;
        if (acao === 'entrar') {
            const host = escolher(hosts);
            const usuario = escolher(['u1', 'u2']);
            entrar(host, usuario);
            passo += ` ${host}|${usuario}`;
        } else if (acao === 'trocar-lista') {
            const todas = playlistService.list();
            if (todas.length > 0) {
                garantirDonoDosDados();
                const alvo = escolher(todas);
                playlistService.setActive(alvo.id);
                storage.saveCredentials({ url: alvo.url, username: alvo.username, password: alvo.password });
                garantirDonoDosDados();
                ativa = `${new URL(alvo.url).hostname}|${alvo.username}`;
                idsReais.set(ativa, listaAtivaId());
            }
        } else if (acao === 'novo-endereco') {
            const indice = inteiro(hosts.length);
            hosts[indice] = `novo${novos++}.tv`;
            entrar(hosts[indice], escolher(['u1', 'u2']));
        } else if (acao === 'sair') {
            playlistService.clearAll();
            storage.clearCredentials();
            ativa = null;
            entrar(escolher(hosts), 'u1');
        } else if (acao === 'perfil') {
            perfil = perfil === 'kid' ? 'default' : 'kid';
            perfilAtivo(perfil);
        } else if (acao === 'favorito') {
            storage.addFavorite({ id: String(100 + inteiro(5)), type: 'channel', title: 'Canal' });
        } else if (acao === 'ocultar') {
            if (inteiro(2) === 0) {
                const id = escolher(CANAIS);
                hiddenChannels.toggle(id);
                if (perfil === 'kid') { if (!canais.delete(id)) canais.add(id); }
            } else {
                const id = escolher(CATEGORIAS_OCULTAS);
                hiddenCategories.toggle(id);
                if (perfil === 'kid') { if (!categoriasOcultas.delete(id)) categoriasOcultas.add(id); }
            }
        } else if (acao === 'bloquear' || acao === 'liberar' || acao === 'padrao') {
            if (ativa) {
                const chave = escolher(CHAVES);
                const m = modelo(ativa);
                const estado = acao === 'bloquear' ? 'bloquear' : acao === 'liberar' ? 'liberar' : 'padrao';
                const outras = playlistService.list();
                expect(parentalService.setKidsEscolha('kid', listaAtivaId(), chave, estado, outras.map(listaIdDe)), passo).toBe(true);
                const chavesDe = (p: { url: string; username: string }) => `${new URL(p.url).hostname}|${p.username}`;
                const naoAtivas = new Set([...outras.map(chavesDe), ...naTabela].filter(k => k !== ativa));
                const tinhaLib = m.lib.has(chave);
                // Liberar aqui o que esta lista bloqueava não solta nas outras (as do cadastro e as já anotadas na tabela): elas guardam o bloqueio
                let soltou = false;
                if (estado !== 'bloquear' && m.blo.has(chave)) {
                    soltou = naoAtivas.size > 0;
                    for (const k of naoAtivas) {
                        const o = modelo(k);
                        if (!o.lib.has(chave) && !o.blo.has(chave)) o.blo.add(chave);
                        naTabela.add(k);
                    }
                } else if (estado === 'bloquear' || (estado === 'padrao' && tinhaLib)) {
                    // Esconder a categoria apaga a liberação das outras listas: bloquear vale em todas
                    for (const k of naTabela) if (k !== ativa) modelo(k).lib.delete(chave);
                }
                naTabela.add(ativa);
                for (const p of outras) idsReais.set(chavesDe(p), listaIdDe(p));
                m.lib.delete(chave);
                m.blo.delete(chave);
                if (estado === 'bloquear') m.blo.add(chave);
                if (estado === 'liberar' || (estado === 'padrao' && soltou)) m.lib.add(chave);
                idsReais.set(ativa, listaAtivaId());
            }
        } else if (acao === 'resposta') {
            if (devoOferecerHeranca()) {
                const resposta = perfil === 'kid' ? 'pendente' : escolher(['sim', 'nao', 'pendente'] as const);
                if (resposta === 'sim') {
                    const origens = origensDaHeranca();
                    aceitarHeranca(escolher(origens).marca);
                } else if (resposta === 'nao') {
                    recusarHeranca();
                } else {
                    adiarHeranca();
                }
                passo += ` ${resposta}`;
            }
        }
        conferir(passo);
    }
}

describe('sequências sorteadas: o que os pais bloquearam ou ocultaram no Kids não volta', () => {
    it('30 sementes de 50 passos (1 a 3 playlists, logins, endereço novo, perfis, respostas, ocultar e bloquear)', () => {
        for (let semente = 1; semente <= 30; semente++) rodar(semente, 50);
    });
});
