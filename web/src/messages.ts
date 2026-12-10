import type { ApiError } from './api';

export const OFFLINE = 'Não deu para falar com a casa. Confira se a VPN está ligada.';
export const EXPIRED = 'Sua sessão fechou por segurança. Entre de novo.';
export const NEEDS_HOME = 'Isso precisa da conexão com a casa.';
export const MISMATCH = 'As duas senhas não estão iguais.';
export const BAD_TYPE = 'Só dá para usar foto JPG ou PNG.';
export const BAD_PHOTO = 'Essa foto não ficou boa para o perfil. Escolha outra.';

export function errorMessage({ error, retry_after_seconds: seconds }: ApiError): string {
  switch (error) {
    case 'invalid_credentials':
      return 'Login ou senha não conferem.';
    case 'too_many_attempts':
      return `Muitas tentativas. Tente de novo em ${Math.max(1, Math.ceil((seconds ?? 60) / 60))} min.`;
    case 'web_not_allowed':
      return 'Crianças entram só pelo app.';
    case 'too_short':
      return 'Use pelo menos 10 caracteres.';
    case 'too_long':
      return 'Use no máximo 256 caracteres.';
    case 'too_common':
      return 'Essa senha é fácil de adivinhar. Escolha outra, sem o seu login.';
    case 'same_as_current':
      return 'A nova senha precisa ser diferente da atual.';
    case 'login_taken':
      return 'Esse login já é de outra pessoa.';
    case 'invalid_login':
      return 'Use de 3 a 64 letras minúsculas, números ou ponto.';
    case 'already_has_access':
      return 'Essa pessoa já tem acesso.';
    case 'unsupported_type':
      return BAD_TYPE;
    case 'bad_photo':
      return BAD_PHOTO;
    case 'in_use':
      return 'Isso está em uso e não pode ser apagado.';
    case 'last_admin':
      return 'A casa precisa de pelo menos um admin. Dê o papel a outra pessoa antes.';
    default:
      return 'Algo deu errado. Tente de novo.';
  }
}
