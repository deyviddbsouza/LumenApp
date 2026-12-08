import '../l10n/generated/app_localizations.dart';

/// Falhas padronizadas da aplicação sem exposição de detalhes sensíveis.
sealed class AppFailure {
  const AppFailure(this.code);

  final String code;

  String localizedMessage(AppLocalizations l10n) {
    return switch (this) {
      NetworkFailure() => l10n.errorNetwork,
      AuthFailure() => l10n.errorAuth,
      ValidationFailure() => l10n.errorValidation,
      StorageFailure() => l10n.errorGeneric,
      UnknownFailure() => l10n.errorGeneric,
    };
  }
}

final class NetworkFailure extends AppFailure {
  const NetworkFailure() : super('network');
}

final class AuthFailure extends AppFailure {
  const AuthFailure() : super('auth');
}

final class ValidationFailure extends AppFailure {
  const ValidationFailure() : super('validation');
}

final class StorageFailure extends AppFailure {
  const StorageFailure() : super('storage');
}

final class UnknownFailure extends AppFailure {
  const UnknownFailure() : super('unknown');
}
