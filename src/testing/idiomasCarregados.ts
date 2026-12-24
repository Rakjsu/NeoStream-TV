// No app, cada idioma fora o português vem de um arquivo à parte (src/i18n/
// carregarTabela.ts). Nos testes as tabelas já estão na memória: a troca de
// idioma aplica na mesma tecla, e quem testa a CARGA registra a sua própria.
import { registrarTabela } from '../i18n';
import { de } from '../i18n/de';
import { en } from '../i18n/en';
import { es } from '../i18n/es';

registrarTabela('en', en);
registrarTabela('es', es);
registrarTabela('de', de);
