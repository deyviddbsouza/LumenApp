import fs from 'fs';
import { logNotice } from '../logError.ts';
import { type UserFinancialData, isProductionRuntime, type LocalDatabaseFile, LOCAL_DB_PATH, createEmptyUserData } from './shared.ts';
import type { DbConstructor } from './base.ts';

/** Armazenamento local (dev) e acesso cru aos dados do usuário. */
export function withLocalStore<TBase extends DbConstructor>(Base: TBase) {
  return class extends Base {
    loadLocal(): LocalDatabaseFile {
      if (this.localCache) return this.localCache;
      if (isProductionRuntime()) {
        // Espelho em memória apenas; nunca ler/gravar arquivo efêmero.
        this.localCache = { users: {}, dataByUser: {} };
        return this.localCache;
      }
      const loaded = this.readLocalFileIfExists();
      if (loaded) {
        this.localCache = loaded;
        return this.localCache;
      }
      this.localCache = { users: {}, dataByUser: {} };
      return this.localCache;
    }

    saveLocal(): void {
      if (!this.localCache || isProductionRuntime()) return;
      try {
        fs.writeFileSync(LOCAL_DB_PATH, JSON.stringify(this.localCache, null, 2), 'utf8');
      } catch (err) {
        logNotice('[Lumen DB] Local cache write skipped:', err);
      }
    }
    /**
     * Dados locais crus do usuário (referência ao armazenamento), incluindo
     * transações soft-deleted. Uso interno das mutações do modo local;
     * quem lê para exibir usa getUserData, que filtra os excluídos.
     */
    getLocalData(userId: string): UserFinancialData {
      const db = this.loadLocal();
      if (!db.dataByUser[userId]) {
        db.dataByUser[userId] = createEmptyUserData();
        this.saveLocal();
      }
      // Arquivo local antigo pode não ter o campo de categorias.
      if (!Array.isArray(db.dataByUser[userId].categories)) {
        db.dataByUser[userId].categories = [];
      }
      if (!Array.isArray(db.dataByUser[userId].goalContributions)) {
        db.dataByUser[userId].goalContributions = [];
      }
      return db.dataByUser[userId];
    }
  };
}
