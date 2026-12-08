/// Tipos de conta suportados pelo Lumen (Seção 5).
enum AccountType { corrente, poupanca, carteira, investimento }

/// Origem de sincronização da conta.
enum DataOrigin { manual, openFinance }

/// Entidade pura de conta financeira (valores em centavos BRL).
class AccountEntity {
  const AccountEntity({
    required this.id,
    required this.userId,
    required this.nome,
    required this.tipo,
    required this.saldoInicialCentavos,
    this.instituicao = '',
    this.origem = DataOrigin.manual,
    this.corHex = '#4DD6FF',
    this.icone = 'account_balance',
    this.arquivada = false,
  });

  final String id;
  final String userId;
  final String nome;
  final AccountType tipo;
  final int saldoInicialCentavos;
  final String instituicao;
  final DataOrigin origem;
  final String corHex;
  final String icone;
  final bool arquivada;
}
