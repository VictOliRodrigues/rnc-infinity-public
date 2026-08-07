/**
 * Dicionário OFFLINE de senhas comuns/vazadas (endurecimento T10.5 · Fase E).
 *
 * Núcleo de alto sinal das senhas mais frequentes em vazamentos públicos
 * (rockyou/SecLists) e dos padrões que reaparecem em qualquer ataque de
 * adivinhação, mais os equivalentes em pt-BR. É **injetado** em
 * `validarPolitica(senha, { senhasComuns })` pela borda de servidor
 * (`apps/web/app/actions/autenticacao.ts`) — o core continua puro e o schema
 * compartilhado do cliente **não** carrega esta lista (bundle leve).
 *
 * Três decisões que valem registrar:
 *
 * 1. **Offline por contrato.** Nada de HIBP nem chamada de rede: saída externa
 *    é restrita no perfil VPS e I/O quebraria a pureza do core. HIBP fica como
 *    realce opcional futuro na borda web (fail-open), nunca aqui.
 * 2. **Tudo em minúsculas.** A comparação em `validarPolitica` é
 *    `senha.toLowerCase()` contra o conjunto; normalizar na construção
 *    (`.toLowerCase()` no build) garante o invariante mesmo se uma entrada for
 *    digitada com caixa por engano — "Password1234" e "password1234" batem.
 * 3. **Curadoria, não exaustão.** Como o mínimo é 12 caracteres, uma senha
 *    curta (`123456`, `senha`) já é barrada pelo tamanho antes de chegar aqui;
 *    as entradas que mais protegem o teto de 12 são as **longas** (sequências,
 *    padrões de teclado, palavra + preenchimento). A lista inclui as curtas
 *    mesmo assim (defesa em profundidade e porque as duas mensagens saem juntas
 *    quando ambas se aplicam). Ampliar é só acrescentar itens a estes arrays —
 *    ou carregar um corpus maior na borda web, uma entrada por linha, minúscula.
 */

/** Clássicas mais comuns (independem de tamanho — defesa em profundidade). */
const CLASSICAS = [
  'password',
  'passw0rd',
  'password1',
  'password12',
  'password123',
  'password1234',
  'password12345',
  'password123456',
  'passwordpassword',
  'p@ssw0rd',
  'p@ssword123',
  'passw0rd123',
  'welcome',
  'welcome1',
  'welcome123',
  'welcome1234',
  'welcome12345',
  'welcome123456',
  'letmein',
  'letmein123',
  'letmein1234',
  'iloveyou',
  'iloveyou123',
  'iloveyou1234',
  'monkey',
  'monkey123',
  'dragon',
  'dragon123',
  'sunshine',
  'sunshine123',
  'princess',
  'princess123',
  'football',
  'football123',
  'baseball',
  'baseball123',
  'superman',
  'superman123',
  'batman123',
  'master',
  'master123',
  'shadow',
  'shadow123',
  'trustno1',
  'whatever',
  'starwars',
  'starwars123',
  'computer',
  'computer123',
  'internet',
  'samsung',
  'michael',
  'michael123',
  'jennifer',
  'liverpool',
  'liverpool1',
  'chocolate',
  'chocolate1',
  'charlie123',
  'thomas123',
  'jordan23',
  'hunter2',
  'ashley123',
  'nicole123',
  'anthony123',
  'daniel123',
];

/** Administrativas e de default — as primeiras que um invasor tenta. */
const ADMINISTRATIVAS = [
  'admin',
  'admin123',
  'admin1234',
  'admin12345',
  'admin123456',
  'administrator',
  'administrador',
  'administrator1',
  'root',
  'root123',
  'root1234',
  'toor',
  'guest',
  'guest123',
  'default',
  'default123',
  'changeme',
  'changeme123',
  'change123',
  'password!',
  'password@123',
  'admin@123',
  'admin@1234',
  'passw0rd!',
  'qwerty@123',
  'superuser',
  'superuser1',
  'operator',
  'operator1',
  'usuario',
  'usuario123',
  'usuario1234',
  'suporte',
  'suporte123',
  'sistema',
  'sistema123',
  'servidor',
  'servidor123',
];

/**
 * Sequências numéricas — as que alcançam ou passam de 12 caracteres importam
 * mais (o tamanho não as barra).
 */
const NUMERICAS = [
  '123456',
  '1234567',
  '12345678',
  '123456789',
  '1234567890',
  '12345678901',
  '123456789012',
  '1234567890123',
  '12345678901234',
  '123456789012345',
  '1234512345',
  '123123123',
  '123123123123',
  '112233445566',
  '123321123321',
  '147258369147',
  '159357456852',
  '0123456789',
  '01234567890',
  '012345678901',
  '000000',
  '0000000000',
  '000000000000',
  '111111',
  '1111111111',
  '111111111111',
  '121212121212',
  '101010101010',
  '999999999999',
  '696969696969',
  '654321654321',
  '987654321000',
  '098765432109',
  '246813579000',
];

/**
 * Padrões de teclado — caminhadas por linhas/colunas, incluindo os "longos" que
 * cabem no teto de 12.
 */
const TECLADO = [
  'qwerty',
  'qwerty123',
  'qwerty1234',
  'qwerty12345',
  'qwerty123456',
  'qwertyuiop',
  'qwertyuiop123',
  'qwertyui',
  'qwe123',
  'qwe123456',
  'qwaszx',
  'qazwsx',
  'qazwsxedc',
  'qazwsxedcrfv',
  'zaqwsxcde',
  '1q2w3e4r',
  '1q2w3e4r5t',
  '1q2w3e4r5t6y',
  '1qaz2wsx',
  '1qaz2wsx3edc',
  '1qazxsw2',
  'zxcvbnm',
  'zxcvbnm123',
  'zxcvbnmasdf',
  'asdfghjkl',
  'asdfghjkl123',
  'asdfghjk',
  'asdf1234',
  'asdfasdfasdf',
  'aaaaaaaaaaaa',
  'abcdefghijkl',
  'abcd1234',
  'abcd12345678',
  'abc123abc123',
  'aaaabbbbcccc',
];

/**
 * Comuns em pt-BR — palavras e combinações frequentes em bases brasileiras,
 * com preenchimentos que chegam a 12+.
 */
const PORTUGUES = [
  'senha',
  'senha123',
  'senha1234',
  'senha12345',
  'senha123456',
  'senhasenha',
  'senha@123',
  'minhasenha',
  'minhasenha123',
  'mudar123',
  'mudar@123',
  'brasil',
  'brasil123',
  'brasil1234',
  'brasil2026',
  'flamengo',
  'flamengo123',
  'corinthians',
  'corinthians1',
  'palmeiras',
  'palmeiras123',
  'saopaulo',
  'saopaulo123',
  'gremio123',
  'vasco123456',
  'futebol',
  'futebol123',
  'familia',
  'familia123',
  'amoreterno',
  'teamo123456',
  'deusefiel',
  'deusefiel123',
  'jesuscristo',
  'jesuscristo1',
  'catolico123',
  'namoro123456',
  'coracao',
  'coracao123',
  'gatinha123',
  'princesa',
  'princesa123',
  'liberdade',
  'liberdade123',
  'trabalho123',
  'empresa123',
  'qualidade',
  'qualidade123',
];

/** Repetições e "quase aleatórias" que na verdade são comuns. */
const REPETICOES = [
  'aaa111222333',
  'abcabcabcabc',
  'passpass1234',
  'zzzzzzzzzzzz',
  'xxxxxxxxxxxx',
  'test1234test',
  'temp12345678',
  'demo12345678',
  'love12345678',
  'god123456789',
];

/**
 * O conjunto final, congelado e todo em minúsculas.
 *
 * `ReadonlySet` no tipo público impede mutação acidental por consumidores; o
 * `.toLowerCase()` no build garante o invariante de caixa da comparação.
 */
export const SENHAS_COMUNS: ReadonlySet<string> = new Set(
  [
    ...CLASSICAS,
    ...ADMINISTRATIVAS,
    ...NUMERICAS,
    ...TECLADO,
    ...PORTUGUES,
    ...REPETICOES,
  ].map((senha) => senha.toLowerCase()),
);
