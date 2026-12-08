// ignore: unused_import
import 'package:intl/intl.dart' as intl;

import 'app_localizations.dart';

// ignore_for_file: type=lint

/// The translations for Portuguese (`pt`).
class AppLocalizationsPt extends AppLocalizations {
  AppLocalizationsPt([String locale = 'pt']) : super(locale);

  @override
  String get appName => 'Lumen';

  @override
  String get appTagline => 'Clareza em cada centavo';

  @override
  String get navHome => 'Início';

  @override
  String get navTransactions => 'Lançamentos';

  @override
  String get navForecast => 'Projeção';

  @override
  String get navAssistant => 'Assistente';

  @override
  String get quickLaunchTooltip => 'Lançamento rápido';

  @override
  String get quickLaunchTitle => 'Lançamento rápido';

  @override
  String get screenSplashTitle => 'Lumen';

  @override
  String get screenOnboardingTitle => 'Boas-vindas';

  @override
  String get screenLoginTitle => 'Entrar no Lumen';

  @override
  String get screenDashboardTitle => 'Núcleo Lumen';

  @override
  String get screenTransactionsTitle => 'Lançamentos';

  @override
  String get screenTransactionDetailTitle => 'Detalhe do lançamento';

  @override
  String get screenAccountsCardsTitle => 'Contas e cartões';

  @override
  String get screenBudgetsTitle => 'Orçamentos';

  @override
  String get screenGoalsTitle => 'Metas';

  @override
  String get screenForecastTitle => 'Linha do tempo de fluxo de caixa';

  @override
  String get screenSimulatorTitle => 'Simulador \"e se\"';

  @override
  String get screenSubscriptionsTitle => 'Assinaturas';

  @override
  String get screenAssistantTitle => 'Assistente de IA';

  @override
  String get screenReportsTitle => 'Relatórios';

  @override
  String get screenSettingsTitle => 'Configurações';

  @override
  String get foundationReadyBadge => 'Fundação ativa';

  @override
  String get foundationSubtitle =>
      'Arquitetura limpa, tema futurista, localização pt-BR e Supabase RLS configurados.';

  @override
  String get themeDarkLabel => 'Tema escuro';

  @override
  String get themeLightLabel => 'Tema claro';

  @override
  String get privacyHideValuesTooltip => 'Ocultar valores';

  @override
  String get privacyShowValuesTooltip => 'Mostrar valores';

  @override
  String get privacyMaskedValue => 'R\$ •••••';

  @override
  String get currencySymbol => 'R\$';

  @override
  String get sampleBalanceLabel => 'Saldo consolidado (exemplo)';

  @override
  String get modulePlannedHint =>
      'Módulo preparado na Fase 0 e pronto para implementação na fase correspondente.';

  @override
  String get openSettingsAction => 'Abrir configurações';

  @override
  String get openAccountsCardsAction => 'Contas e cartões';

  @override
  String get openBudgetsAction => 'Orçamentos';

  @override
  String get openGoalsAction => 'Metas';

  @override
  String get openSimulatorAction => 'Simulador \"e se\"';

  @override
  String get openSubscriptionsAction => 'Assinaturas';

  @override
  String get openReportsAction => 'Relatórios';

  @override
  String get backAction => 'Voltar';

  @override
  String get errorGeneric =>
      'Não foi possível concluir a operação. Tente novamente.';

  @override
  String get errorNetwork =>
      'Sem conexão no momento. Seus dados locais continuam disponíveis.';

  @override
  String get errorAuth => 'Sua sessão expirou. Entre novamente para continuar.';

  @override
  String get errorValidation =>
      'Verifique os dados informados antes de continuar.';
}
