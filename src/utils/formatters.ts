// Fachada de compatibilidade: a implementação vive em módulos por
// responsabilidade (categoryCatalog, moneyFormat, textFormat,
// dateFormat, quickEntryParser). Imports antigos de './formatters'
// continuam válidos; código novo pode importar direto do módulo.
// Extensões .ts explícitas: este arquivo é alcançável pelo servidor
// (via categories.ts/reminders.ts) e o Node ESM de produção exige.
export * from './categoryCatalog.ts';
export * from './moneyFormat.ts';
export * from './textFormat.ts';
export * from './dateFormat.ts';
export * from './quickEntryParser.ts';
