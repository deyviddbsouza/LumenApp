import 'package:flutter_test/flutter_test.dart';
import 'package:lumen/domain/entities/account_entity.dart';
import 'package:lumen/domain/entities/category_entity.dart';
import 'package:lumen/domain/entities/transaction_entity.dart';

void main() {
  group('Entidades de domínio', () {
    test('AccountEntity e CategoryEntity preservam centavos inteiros', () {
      const account = AccountEntity(
        id: 'acc-1',
        userId: 'usr-1',
        nome: 'Conta Principal',
        tipo: AccountType.corrente,
        saldoInicialCentavos: 150000,
      );
      const category = CategoryEntity(
        id: 'cat-1',
        nome: 'Mercado',
        icone: 'shopping_cart',
        corHex: '#3DDC97',
        tipo: CategoryType.despesa,
        ehPadrao: true,
      );

      expect(account.saldoInicialCentavos, 150000);
      expect(category.ehPadrao, isTrue);
    });

    test('TransactionEntity exige valor em centavos positivo', () {
      expect(
        () => TransactionEntity(
          id: 'tx-1',
          userId: 'usr-1',
          valorCentavos: 0,
          tipo: TransactionType.despesa,
          data: DateTime(2026, 12, 8),
        ),
        throwsAssertionError,
      );
    });
  });
}
