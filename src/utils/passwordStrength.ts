/*
 * Medidor de força de senha calculado localmente, sem biblioteca.
 *
 * É só orientação visual: quem decide se a senha é aceita continua
 * sendo validatePassword (authValidation.ts), compartilhado entre
 * front e servidor — o medidor nunca afrouxa nem aperta a regra.
 * Uma senha pode passar nas 5 regras e ainda ser "fraca" aqui
 * (ex.: "Senha@123"), e é exatamente esse o recado útil.
 *
 * Pontuação 0–100 a partir de comprimento, variedade de classes,
 * sequências/repetições, padrões comuns (palavras óbvias, teclado,
 * anos) e conter nome/e-mail do próprio usuário. Nada sai do
 * aparelho: a senha não é enviada nem registrada para medir.
 */

export type PasswordStrengthLevel = 0 | 1 | 2 | 3;

export interface PasswordStrength {
  /** 0–100. */
  score: number;
  level: PasswordStrengthLevel;
  label: 'Fraca' | 'Média' | 'Forte' | 'Excelente';
  /** Dica curta do principal problema, quando há um óbvio. */
  hint: string | null;
}

export interface PasswordStrengthContext {
  name?: string;
  email?: string;
}

/** Palavras/padrões que aparecem em senhas vazadas o tempo todo. */
const COMMON_PATTERNS = [
  'senha',
  'password',
  'lumen',
  'admin',
  'qwerty',
  'asdf',
  'zxcv',
  '123456',
  '12345',
  '1234',
  'abc123',
  'iloveyou',
  'futebol',
  'brasil',
  'mudar',
  'trocar',
  'bemvindo',
  'welcome',
  'letmein',
  'monkey',
  'dragon',
  'master',
  'sunshine',
  'princess',
  'football',
  'baseball',
  'superman',
  'batman',
  'login',
  'usuario',
  'user',
  'teste',
  'test',
  'demo',
  'secret',
  'segredo',
  'deus',
  'amor',
  'jesus',
  'flamengo',
  'corinthians',
  'palmeiras',
];

/** Remove acentos e baixa a caixa para comparar padrões/nome/e-mail. */
const normalize = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

/** Troca os leetspeak mais comuns para "S3nh@" não escapar do padrão. */
const deLeet = (value: string): string =>
  value
    .replace(/@/g, 'a')
    .replace(/4/g, 'a')
    .replace(/3/g, 'e')
    .replace(/1/g, 'i')
    .replace(/!/g, 'i')
    .replace(/0/g, 'o')
    .replace(/\$/g, 's')
    .replace(/5/g, 's')
    .replace(/7/g, 't');

/** Maior sequência crescente/decrescente (abcd, 4321, ...) na senha. */
function longestSequence(password: string): number {
  const lower = password.toLowerCase();
  let longest = 1;
  let current = 1;
  let direction = 0;
  for (let i = 1; i < lower.length; i += 1) {
    const diff = lower.charCodeAt(i) - lower.charCodeAt(i - 1);
    if (diff === 1 || diff === -1) {
      if (diff === direction) {
        current += 1;
      } else {
        direction = diff;
        current = 2;
      }
      longest = Math.max(longest, current);
    } else {
      direction = 0;
      current = 1;
    }
  }
  return longest;
}

/** Maior repetição do mesmo caractere (aaaa, 1111, ...). */
function longestRepeat(password: string): number {
  let longest = password ? 1 : 0;
  let current = 1;
  for (let i = 1; i < password.length; i += 1) {
    current = password[i] === password[i - 1] ? current + 1 : 1;
    longest = Math.max(longest, current);
  }
  return longest;
}

/** Trechos pessoais (nome, sobrenome, parte local do e-mail) ≥3 letras. */
function personalTokens(context: PasswordStrengthContext): string[] {
  const tokens = new Set<string>();
  const add = (raw: string | undefined) => {
    if (!raw) return;
    for (const part of normalize(raw).split(/[^a-z0-9]+/)) {
      if (part.length >= 3) tokens.add(part);
    }
  };
  add(context.name);
  add(context.email?.split('@')[0]);
  return [...tokens];
}

export function measurePasswordStrength(
  password: string,
  context: PasswordStrengthContext = {}
): PasswordStrength {
  if (!password) {
    return { score: 0, level: 0, label: 'Fraca', hint: null };
  }

  const checks = {
    lower: /[a-zà-öø-ÿ]/.test(password),
    upper: /[A-ZÀ-ÖØ-Þ]/.test(password),
    digit: /[0-9]/.test(password),
    special: /[^A-Za-z0-9À-ÿ\s]/.test(password),
    space: /\s/.test(password),
  };
  const classes = Object.values(checks).filter(Boolean).length;
  const uniqueChars = new Set(password).size;

  // Base: comprimento manda mais que variedade (frase longa ganha
  // de senha curta "complexa"), variedade e unicidade completam.
  let score = 0;
  score += Math.min(password.length, 20) * 3; // até 60
  if (password.length >= 12) score += 8;
  if (password.length >= 16) score += 7;
  score += classes * 5; // até 25
  score += Math.min(uniqueChars, 12); // até 12

  let hint: string | null = null;
  const penalize = (points: number, message: string) => {
    score -= points;
    // A dica é a do maior problema; a primeira (mais grave) fica.
    if (!hint) hint = message;
  };

  const normalized = deLeet(normalize(password));

  // Nome/e-mail dentro da senha é o chute mais fácil de quem conhece
  // o dono da conta — penalidade maior que padrão genérico.
  const personal = personalTokens(context).some((token) =>
    normalized.includes(token)
  );
  if (personal) {
    penalize(35, 'Evite usar seu nome ou e-mail na senha.');
  }

  if (COMMON_PATTERNS.some((pattern) => normalized.includes(pattern))) {
    penalize(30, 'Evite palavras e padrões muito comuns.');
  }

  // Ano solto (nascimento, ano atual) é o enfeite mais previsível.
  if (/(19|20)\d{2}/.test(password)) {
    penalize(10, 'Evite anos e datas fáceis de adivinhar.');
  }

  const sequence = longestSequence(password);
  if (sequence >= 4) {
    penalize(
      Math.min(25, (sequence - 3) * 8),
      'Evite sequências como abcd ou 1234.'
    );
  }

  const repeat = longestRepeat(password);
  if (repeat >= 3) {
    penalize(
      Math.min(20, (repeat - 2) * 7),
      'Evite repetir o mesmo caractere várias vezes.'
    );
  }

  // Poucos caracteres distintos = espaço de busca pequeno, mesmo
  // com comprimento (ex.: "AaAaAaAa1!").
  if (password.length >= 8 && uniqueChars < 8) {
    penalize(12, 'Use caracteres mais variados.');
  }

  if (password.length < 8) {
    penalize(15, 'Use pelo menos 8 caracteres — quanto mais, melhor.');
  } else if (!hint && password.length < 12) {
    hint = 'Senhas mais longas são bem mais difíceis de quebrar.';
  }

  score = Math.max(0, Math.min(100, Math.round(score)));

  // Teto por comprimento: senha curta não vira "excelente" só por
  // misturar símbolos, e padrão comum/pessoal nunca passa de média.
  if (password.length < 10) score = Math.min(score, 49);
  if (personal) score = Math.min(score, 39);

  const level: PasswordStrengthLevel =
    score < 40 ? 0 : score < 65 ? 1 : score < 85 ? 2 : 3;
  const label = (['Fraca', 'Média', 'Forte', 'Excelente'] as const)[level];

  return { score, level, label, hint };
}
