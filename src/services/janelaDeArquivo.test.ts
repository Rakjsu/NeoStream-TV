// Janela de arquivo do canal (T056): a regra pura por trás da agenda e da grade.
import { describe, it, expect } from 'vitest';
import { diasDeArquivo, dentroDoArquivo, avisoArquivoExpirado, diasAtrasDaGrade } from './janelaDeArquivo';

const DIA = 86_400_000;
const AGORA = Date.UTC(2026, 8, 15, 20, 0, 0);

describe('diasDeArquivo', () => {
    it('lê número e string (painéis mandam os dois)', () => {
        expect(diasDeArquivo({ tv_archive_duration: 3 })).toBe(3);
        expect(diasDeArquivo({ tv_archive_duration: '7' })).toBe(7);
    });

    it('0, ausente, negativo ou lixo = desconhecido (0)', () => {
        expect(diasDeArquivo({ tv_archive_duration: 0 })).toBe(0);
        expect(diasDeArquivo({})).toBe(0);
        expect(diasDeArquivo({ tv_archive_duration: null })).toBe(0);
        expect(diasDeArquivo({ tv_archive_duration: -2 })).toBe(0);
        expect(diasDeArquivo({ tv_archive_duration: 'abc' })).toBe(0);
    });
});

describe('dentroDoArquivo', () => {
    it('programa que começou dentro da janela está no arquivo; antes dela, não', () => {
        const canal = { tv_archive_duration: 2 };
        expect(dentroDoArquivo({ start: AGORA - DIA }, canal, AGORA)).toBe(true);
        expect(dentroDoArquivo({ start: AGORA - 2 * DIA }, canal, AGORA)).toBe(true);
        expect(dentroDoArquivo({ start: AGORA - 2 * DIA - 1 }, canal, AGORA)).toBe(false);
        expect(dentroDoArquivo({ start: AGORA - 3 * DIA }, canal, AGORA)).toBe(false);
    });

    it('duração desconhecida NUNCA bloqueia (catálogo do cache vem sem o campo)', () => {
        expect(dentroDoArquivo({ start: AGORA - 30 * DIA }, { tv_archive_duration: 0 }, AGORA)).toBe(true);
        expect(dentroDoArquivo({ start: AGORA - 30 * DIA }, {}, AGORA)).toBe(true);
    });
});

describe('avisoArquivoExpirado', () => {
    it('singular e plural', () => {
        expect(avisoArquivoExpirado(1)).toBe('Este canal guarda só 1 dia de programas passados.');
        expect(avisoArquivoExpirado(3)).toBe('Este canal guarda só 3 dias de programas passados.');
    });
});

describe('diasAtrasDaGrade', () => {
    it('sem canal com o campo continua 1 dia (o limite de antes)', () => {
        expect(diasAtrasDaGrade([])).toBe(1);
        expect(diasAtrasDaGrade([{ tv_archive_duration: 0 }, {}])).toBe(1);
    });

    it('usa o maior arquivo entre os canais, com teto de 7', () => {
        expect(diasAtrasDaGrade([{ tv_archive_duration: 1 }, { tv_archive_duration: '3' }])).toBe(3);
        expect(diasAtrasDaGrade([{ tv_archive_duration: 365 }])).toBe(7);
    });
});
