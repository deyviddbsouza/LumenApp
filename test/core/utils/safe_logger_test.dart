import 'package:flutter_test/flutter_test.dart';
import 'package:lumen/core/utils/safe_logger.dart';

void main() {
  group('SafeLogger', () {
    test('redata CPF, tokens Bearer e valores monetários', () {
      final sanitized = SafeLogger.sanitize(
        'Usuario CPF 123.456.789-00 com Bearer abc.def.ghi e saldo R\$ 4.285,90',
      );

      expect(sanitized, isNot(contains('123.456.789-00')));
      expect(sanitized, isNot(contains('abc.def.ghi')));
      expect(sanitized, isNot(contains('4.285,90')));
      expect(sanitized, contains('[CPF_REDACTED]'));
      expect(sanitized, contains('[TOKEN_REDACTED]'));
      expect(sanitized, contains('[VALOR_REDACTED]'));
    });
  });
}
