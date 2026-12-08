import 'package:flutter_test/flutter_test.dart';
import 'package:lumen/core/utils/money_formatter.dart';

void main() {
  group('MoneyFormatter', () {
    test('formata valores inteiros em centavos para BRL', () {
      expect(MoneyFormatter.formatBrl(0), 'R\$ 0,00');
      expect(MoneyFormatter.formatBrl(4500), 'R\$ 45,00');
      expect(MoneyFormatter.formatBrl(428590), 'R\$ 4.285,90');
      expect(MoneyFormatter.formatBrl(-12345), '-R\$ 123,45');
    });

    test('oculta valor quando modo privacidade está ativo', () {
      expect(
        MoneyFormatter.formatBrl(428590, hidden: true),
        'R\$ •••••',
      );
    });

    test('converte entradas em reais para centavos inteiros', () {
      expect(MoneyFormatter.parseBrlToCents('45,90'), 4590);
      expect(MoneyFormatter.parseBrlToCents('1.250,00'), 125000);
      expect(MoneyFormatter.parseBrlToCents('R\$ 80'), 8000);
      expect(MoneyFormatter.parseBrlToCents('R\$ 12,5'), 1250);
      expect(MoneyFormatter.parseBrlToCents('-12,34'), -1234);
    });

    test('rejeita entradas monetárias inválidas', () {
      expect(MoneyFormatter.parseBrlToCents(''), isNull);
      expect(MoneyFormatter.parseBrlToCents('abc'), isNull);
      expect(MoneyFormatter.parseBrlToCents('12,345'), isNull);
    });
  });
}
