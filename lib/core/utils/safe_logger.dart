import 'dart:developer' as developer;

/// Logger seguro que impede registro acidental de dados sensíveis (tokens, saldos, CPF).
class SafeLogger {
  const SafeLogger._();

  static final RegExp _cpfRegex = RegExp(r'\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b');
  static final RegExp _bearerRegex = RegExp(
    r'(Bearer\s+)[A-Za-z0-9\-_\.]+',
    caseSensitive: false,
  );
  static final RegExp _currencyRegex = RegExp(r'R\$\s*-?[\d\.]+,\d{2}');

  static String sanitize(String message) {
    return message
        .replaceAll(_cpfRegex, '[CPF_REDACTED]')
        .replaceAllMapped(_bearerRegex, (m) => '${m.group(1)}[TOKEN_REDACTED]')
        .replaceAll(_currencyRegex, '[VALOR_REDACTED]');
  }

  static void info(String message, {String name = 'Lumen'}) {
    developer.log(sanitize(message), name: name);
  }

  static void error(
    String message, {
    String name = 'Lumen',
    Object? error,
  }) {
    developer.log(
      sanitize(message),
      name: name,
      level: 1000,
      error: error == null ? null : sanitize(error.toString()),
    );
  }
}
