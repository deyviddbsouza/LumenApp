import type { DbConstructor } from './base.ts';
import { withUsersAuth } from './usersAuth.ts';
import { withUsersProfile } from './usersProfile.ts';
import { withUsersPassword } from './usersPassword.ts';

/** Repositório de usuários, perfil, senha e versão de sessão (composto). */
export function withUsers<TBase extends DbConstructor>(Base: TBase) {
  return withUsersPassword(withUsersProfile(withUsersAuth(Base)));
}
