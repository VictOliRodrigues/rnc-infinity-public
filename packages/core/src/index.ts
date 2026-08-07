// Barrel export de @rnc/core — o ponto de entrada que a web consome.
//
// Áreas já implementadas:
//   enums                 StatusRnc, TipoNaoConformidade, Disposicao, Papel
//                         + StatusRac, FormaDeteccao, TipoAcaoRac (E11 · T11.1)
//   tipos                 UsuarioSessao (sessão em E2, visibilidade em E5)
//   autenticacao/*        sessão (8h), papéis, rate limit (5/15min), política de senha
//   assinatura            carimbo, texto padronizado e imutabilidade do campo
//   estado/status         partição em aberto/encerrado (E3)
//   cadastros/*           integridade (último RGQ, inativação de setor) e
//                         senha temporária (E3)
//   schemas/autenticacao  login, troca de senha, confirmação (Zod)
//   schemas/cadastros     setor e usuário (E3)
//   datas                 data civil como string ISO AAAA-MM-DD (E4)
//   numeracao             formatarNumero e proximoSequencial (E4 · T4.1)
//                         + formatarNumeroRac (E11 · T11.1)
//   schemas/abertura      FOR 004 — abertura (E4 · T4.2 e T4.3)
//   visibilidade          podeVer e whereVisibilidade (E5 · T5.1)
//   pendencias            pendenciasDe → grupos + where por perfil (E5 · T5.3)
//   estado/parado         carimbo de referência por status e dias parados (E5 · T5.2)
//   estado/acoes          matriz §6 como predicado (E5 · T5.4)
//
//   schemas/tratativa     FOR 004 — designação e tratativa (E6 · T6.1 a T6.4)
//   estado/transicao      máquina de estados: transicao(acao, ctx) e destinoDe
//                         (E7 · T7.4) — construída SOBRE a tabela de
//                         estado/acoes, delegando a guarda a podeExecutar
//   schemas/verificacao   FOR 004 — seção 3 (eficácia) e cancelamento (E7)
//
//   auditoria             ações de §9, diferença antes/depois e guarda de
//                         segredo no detalhe (E8 · T8.1)
//   schemas/correcao      correção pós-assinatura: justificativa obrigatória e
//                         a lista de campos corrigíveis por seção (E8 · T8.3)
export * from './enums';
export * from './tipos';

export * from './datas';
export * from './numeracao';

export * from './autenticacao/sessao';
export * from './autenticacao/papeis';
export * from './autenticacao/rate-limit';
export * from './autenticacao/politica-senha';
export * from './autenticacao/senhas-comuns';

export * from './assinatura';
export * from './auditoria';

export * from './estado/status';
export * from './estado/parado';
export * from './estado/acoes';
export * from './estado/transicao';

// Máquina de estados do RAC (E11 · T11.4/T11.5 + E12) — espelha estado/ do RNC,
// com a sua própria matriz. Nomes distintos (AcaoRac, transicaoRac, …), sem
// colisão com os do RNC. A partição de status (E12) sustenta a guarda do
// cancelamento, como estado/status no RNC.
export * from './estado-rac/status';
export * from './estado-rac/acoes-rac';
export * from './estado-rac/transicao-rac';
export * from './estado-rac/parado-rac';

export * from './visibilidade';
export * from './pendencias';

// Visibilidade e pendências do RAC (E11 · T11.2–T11.5) — espelham as do RNC, com
// o eixo das ações. Nomes distintos (podeVerRac, GrupoPendenciaRac, …).
export * from './visibilidade-rac';
export * from './pendencias-rac';

export * from './cadastros/integridade';
export * from './cadastros/senha-temporaria';

export * from './schemas/autenticacao';
export * from './schemas/cadastros';
export * from './schemas/abertura';
export * from './schemas/tratativa';
export * from './schemas/verificacao';
export * from './schemas/correcao';

// Schemas do RAC (E11 · T11.2/T11.4/T11.5): abertura (§7.1) e tratamento em duas
// etapas (§7.2). Nomes distintos dos schemas do RNC — sem colisão no barrel.
export * from './schemas/abertura-rac';
export * from './schemas/tratamento-rac';

// Schemas do RAC (E12): verificação/cancelamento (§7.3/§9) e conclusão de ação do
// plano (§7.4). Nomes distintos dos do RNC — sem colisão no barrel.
export * from './schemas/verificacao-rac';
export * from './schemas/plano-acao-rac';
