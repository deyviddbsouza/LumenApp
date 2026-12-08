import 'package:intl/intl.dart';

/// Utilitário de formatação e parsing monetário exclusivamente em centavos inteiros (BRL).
class MoneyFormatter {
  const MoneyFormatter._();

  static final NumberFormat _brlFormat = NumberFormat.currency(
    locale: 'pt_BR',
    symbol: 'R\$',
    decimalDigits: 2,
  );

  /// Formata [cents] inteiros em BRL usando separadores brasileiros (`R$ 1.234,56`).
  /// Evita `double` na lógica de negócio; divide apenas para exibição via string.
  static String formatBrl(
    int cents, {
    bool hidden = false,
    String hiddenMask = 'R\$ •••••',
  }) {
    if (hidden) return hiddenMask;
    final isNegative = cents < 0;
    final absCents = cents.abs();
    final integerPart = absCents ~/ 100;
    final decimalPart = absCents % 100;
    final formattedInteger = NumberFormat.decimalPattern('pt_BR').format(
      integerPart,
    );
    final formattedDecimals = decimalPart.toString().padLeft(2, '0');
    final prefix = isNegative ? '-R\$' : 'R\$';
    return '$prefix $formattedInteger,$formattedDecimals';
  }

  /// Analisa uma entrada textual em português (`"45,90"`, `"1.250,00"`, `"R$ 80"`) para centavos.
  /// Retorna `null` se a string não representar um valor monetário válido.
  static int? parseBrlToCents(String raw) {
    final cleaned = raw
        .trim()
        .replaceAll('R\$', '')
        .replaceAll(' ', '')
        .replaceAll('\u00A0', '');
    if (cleaned.isEmpty) return null;

    final isNegative = cleaned.startsWith('-');
    final unsigned = isNegative ? cleaned.substring(1) : cleaned;
    if (unsigned.isEmpty) return null;

    final normalized = _normalizeSeparators(unsigned);
    if (normalized == null) return null;

    final parts = normalized.split('.');
    if (parts.length > 2) return null;

    final reais = int.tryParse(parts[0].isEmpty ? '0' : parts[0]);
    if (reais == null) return null;

    var centavos = 0;
    if (parts.length == 2) {
      final dec = parts[1];
      if (dec.length > 2) return null;
      final padded = dec.padRight(2, '0');
      final parsedDec = int.tryParse(padded);
      if (parsedDec == null) return null;
      centavos = parsedDec;
    }

    final total = reais * 100 + centavos;
    return isNegative ? -total : total;
  }

  static String? _normalizeSeparators(String input) {
    if (input.contains(',')) {
      final withoutThousands = input.replaceAll('.', '');
      final commaSplit = withoutThousands.split(',');
      if (commaSplit.length != 2) return null;
      return '${commaSplit[0]}.${commaSplit[1]}';
    }
    if (RegExp(r'^\d{1,3}(\.\d{3})+$').hasMatch(input)) {
      return input.replaceAll('.', '');
    }
    if (RegExp(r'^\d+(\.\d{1,2})?$').hasMatch(input)) {
      return input;
    }
    return null;
  }

  static NumberFormat get brlFormatter => _brlFormat;
}
