import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:material_ui/material_ui.dart' show GlobalMaterialLocalizations;
import 'package:intl/intl.dart' as intl;

import 'app_localizations_pt.dart';

// ignore_for_file: type=lint

/// Callers can lookup localized strings with an instance of AppLocalizations
/// returned by `AppLocalizations.of(context)`.
///
/// Applications need to include `AppLocalizations.delegate()` in their app's
/// `localizationDelegates` list, and the locales they support in the app's
/// `supportedLocales` list. For example:
///
/// ```dart
/// import 'generated/app_localizations.dart';
///
/// return MaterialApp(
///   localizationsDelegates: AppLocalizations.localizationsDelegates,
///   supportedLocales: AppLocalizations.supportedLocales,
///   home: MyApplicationHome(),
/// );
/// ```
///
/// ## Update pubspec.yaml
///
/// Please make sure to update your pubspec.yaml to include the following
/// packages:
///
/// ```yaml
/// dependencies:
///   # Internationalization support.
///   flutter_localizations:
///     sdk: flutter
///   intl: any # Use the pinned version from flutter_localizations
///
///   # Rest of dependencies
/// ```
///
/// ## iOS Applications
///
/// iOS applications define key application metadata, including supported
/// locales, in an Info.plist file that is built into the application bundle.
/// To configure the locales supported by your app, you’ll need to edit this
/// file.
///
/// First, open your project’s ios/Runner.xcworkspace Xcode workspace file.
/// Then, in the Project Navigator, open the Info.plist file under the Runner
/// project’s Runner folder.
///
/// Next, select the Information Property List item, select Add Item from the
/// Editor menu, then select Localizations from the pop-up menu.
///
/// Select and expand the newly-created Localizations item then, for each
/// locale your application supports, add a new item and select the locale
/// you wish to add from the pop-up menu in the Value field. This list should
/// be consistent with the languages listed in the AppLocalizations.supportedLocales
/// property.
abstract class AppLocalizations {
  AppLocalizations(String locale)
    : localeName = intl.Intl.canonicalizedLocale(locale.toString());

  final String localeName;

  static AppLocalizations? of(BuildContext context) {
    return Localizations.of<AppLocalizations>(context, AppLocalizations);
  }

  static const LocalizationsDelegate<AppLocalizations> delegate =
      _AppLocalizationsDelegate();

  /// A list of this localizations delegate along with the default localizations
  /// delegates.
  ///
  /// Returns a list of localizations delegates containing this delegate along with
  /// GlobalMaterialLocalizations.delegates.
  ///
  /// Additional delegates can be added by appending to this list in
  /// MaterialApp. This list does not have to be used at all if a custom list
  /// of delegates is preferred or required.
  static const List<LocalizationsDelegate<dynamic>> localizationsDelegates =
      <LocalizationsDelegate<dynamic>>[
        delegate,
        ...GlobalMaterialLocalizations.delegates,
      ];

  /// A list of this localizations delegate's supported locales.
  static const List<Locale> supportedLocales = <Locale>[Locale('pt')];

  /// No description provided for @appName.
  ///
  /// In pt, this message translates to:
  /// **'Lumen'**
  String get appName;

  /// No description provided for @appTagline.
  ///
  /// In pt, this message translates to:
  /// **'Clareza em cada centavo'**
  String get appTagline;

  /// No description provided for @navHome.
  ///
  /// In pt, this message translates to:
  /// **'Início'**
  String get navHome;

  /// No description provided for @navTransactions.
  ///
  /// In pt, this message translates to:
  /// **'Lançamentos'**
  String get navTransactions;

  /// No description provided for @navForecast.
  ///
  /// In pt, this message translates to:
  /// **'Projeção'**
  String get navForecast;

  /// No description provided for @navAssistant.
  ///
  /// In pt, this message translates to:
  /// **'Assistente'**
  String get navAssistant;

  /// No description provided for @quickLaunchTooltip.
  ///
  /// In pt, this message translates to:
  /// **'Lançamento rápido'**
  String get quickLaunchTooltip;

  /// No description provided for @quickLaunchTitle.
  ///
  /// In pt, this message translates to:
  /// **'Lançamento rápido'**
  String get quickLaunchTitle;

  /// No description provided for @screenSplashTitle.
  ///
  /// In pt, this message translates to:
  /// **'Lumen'**
  String get screenSplashTitle;

  /// No description provided for @screenOnboardingTitle.
  ///
  /// In pt, this message translates to:
  /// **'Boas-vindas'**
  String get screenOnboardingTitle;

  /// No description provided for @screenLoginTitle.
  ///
  /// In pt, this message translates to:
  /// **'Entrar no Lumen'**
  String get screenLoginTitle;

  /// No description provided for @screenDashboardTitle.
  ///
  /// In pt, this message translates to:
  /// **'Núcleo Lumen'**
  String get screenDashboardTitle;

  /// No description provided for @screenTransactionsTitle.
  ///
  /// In pt, this message translates to:
  /// **'Lançamentos'**
  String get screenTransactionsTitle;

  /// No description provided for @screenTransactionDetailTitle.
  ///
  /// In pt, this message translates to:
  /// **'Detalhe do lançamento'**
  String get screenTransactionDetailTitle;

  /// No description provided for @screenAccountsCardsTitle.
  ///
  /// In pt, this message translates to:
  /// **'Contas e cartões'**
  String get screenAccountsCardsTitle;

  /// No description provided for @screenBudgetsTitle.
  ///
  /// In pt, this message translates to:
  /// **'Orçamentos'**
  String get screenBudgetsTitle;

  /// No description provided for @screenGoalsTitle.
  ///
  /// In pt, this message translates to:
  /// **'Metas'**
  String get screenGoalsTitle;

  /// No description provided for @screenForecastTitle.
  ///
  /// In pt, this message translates to:
  /// **'Linha do tempo de fluxo de caixa'**
  String get screenForecastTitle;

  /// No description provided for @screenSimulatorTitle.
  ///
  /// In pt, this message translates to:
  /// **'Simulador \"e se\"'**
  String get screenSimulatorTitle;

  /// No description provided for @screenSubscriptionsTitle.
  ///
  /// In pt, this message translates to:
  /// **'Assinaturas'**
  String get screenSubscriptionsTitle;

  /// No description provided for @screenAssistantTitle.
  ///
  /// In pt, this message translates to:
  /// **'Assistente de IA'**
  String get screenAssistantTitle;

  /// No description provided for @screenReportsTitle.
  ///
  /// In pt, this message translates to:
  /// **'Relatórios'**
  String get screenReportsTitle;

  /// No description provided for @screenSettingsTitle.
  ///
  /// In pt, this message translates to:
  /// **'Configurações'**
  String get screenSettingsTitle;

  /// No description provided for @foundationReadyBadge.
  ///
  /// In pt, this message translates to:
  /// **'Fundação ativa'**
  String get foundationReadyBadge;

  /// No description provided for @foundationSubtitle.
  ///
  /// In pt, this message translates to:
  /// **'Arquitetura limpa, tema futurista, localização pt-BR e Supabase RLS configurados.'**
  String get foundationSubtitle;

  /// No description provided for @themeDarkLabel.
  ///
  /// In pt, this message translates to:
  /// **'Tema escuro'**
  String get themeDarkLabel;

  /// No description provided for @themeLightLabel.
  ///
  /// In pt, this message translates to:
  /// **'Tema claro'**
  String get themeLightLabel;

  /// No description provided for @privacyHideValuesTooltip.
  ///
  /// In pt, this message translates to:
  /// **'Ocultar valores'**
  String get privacyHideValuesTooltip;

  /// No description provided for @privacyShowValuesTooltip.
  ///
  /// In pt, this message translates to:
  /// **'Mostrar valores'**
  String get privacyShowValuesTooltip;

  /// No description provided for @privacyMaskedValue.
  ///
  /// In pt, this message translates to:
  /// **'R\$ •••••'**
  String get privacyMaskedValue;

  /// No description provided for @currencySymbol.
  ///
  /// In pt, this message translates to:
  /// **'R\$'**
  String get currencySymbol;

  /// No description provided for @sampleBalanceLabel.
  ///
  /// In pt, this message translates to:
  /// **'Saldo consolidado (exemplo)'**
  String get sampleBalanceLabel;

  /// No description provided for @modulePlannedHint.
  ///
  /// In pt, this message translates to:
  /// **'Módulo preparado na Fase 0 e pronto para implementação na fase correspondente.'**
  String get modulePlannedHint;

  /// No description provided for @openSettingsAction.
  ///
  /// In pt, this message translates to:
  /// **'Abrir configurações'**
  String get openSettingsAction;

  /// No description provided for @openAccountsCardsAction.
  ///
  /// In pt, this message translates to:
  /// **'Contas e cartões'**
  String get openAccountsCardsAction;

  /// No description provided for @openBudgetsAction.
  ///
  /// In pt, this message translates to:
  /// **'Orçamentos'**
  String get openBudgetsAction;

  /// No description provided for @openGoalsAction.
  ///
  /// In pt, this message translates to:
  /// **'Metas'**
  String get openGoalsAction;

  /// No description provided for @openSimulatorAction.
  ///
  /// In pt, this message translates to:
  /// **'Simulador \"e se\"'**
  String get openSimulatorAction;

  /// No description provided for @openSubscriptionsAction.
  ///
  /// In pt, this message translates to:
  /// **'Assinaturas'**
  String get openSubscriptionsAction;

  /// No description provided for @openReportsAction.
  ///
  /// In pt, this message translates to:
  /// **'Relatórios'**
  String get openReportsAction;

  /// No description provided for @backAction.
  ///
  /// In pt, this message translates to:
  /// **'Voltar'**
  String get backAction;

  /// No description provided for @errorGeneric.
  ///
  /// In pt, this message translates to:
  /// **'Não foi possível concluir a operação. Tente novamente.'**
  String get errorGeneric;

  /// No description provided for @errorNetwork.
  ///
  /// In pt, this message translates to:
  /// **'Sem conexão no momento. Seus dados locais continuam disponíveis.'**
  String get errorNetwork;

  /// No description provided for @errorAuth.
  ///
  /// In pt, this message translates to:
  /// **'Sua sessão expirou. Entre novamente para continuar.'**
  String get errorAuth;

  /// No description provided for @errorValidation.
  ///
  /// In pt, this message translates to:
  /// **'Verifique os dados informados antes de continuar.'**
  String get errorValidation;
}

class _AppLocalizationsDelegate
    extends LocalizationsDelegate<AppLocalizations> {
  const _AppLocalizationsDelegate();

  @override
  Future<AppLocalizations> load(Locale locale) {
    return SynchronousFuture<AppLocalizations>(lookupAppLocalizations(locale));
  }

  @override
  bool isSupported(Locale locale) =>
      <String>['pt'].contains(locale.languageCode);

  @override
  bool shouldReload(_AppLocalizationsDelegate old) => false;
}

AppLocalizations lookupAppLocalizations(Locale locale) {
  // Lookup logic when only language code is specified.
  switch (locale.languageCode) {
    case 'pt':
      return AppLocalizationsPt();
  }

  throw FlutterError(
    'AppLocalizations.delegate failed to load unsupported locale "$locale". This is likely '
    'an issue with the localizations generation tool. Please file an issue '
    'on GitHub with a reproducible sample app and the gen-l10n configuration '
    'that was used.',
  );
}
