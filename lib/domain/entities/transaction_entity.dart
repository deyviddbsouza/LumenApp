/// Tipo de lançamento financeiro.
enum TransactionType { receita, despesa, transferencia }

/// Status de liquidação do lançamento.
enum TransactionStatus { pago, pendente }

/// Origem do registro do lançamento.
enum TransactionOrigin { manual, voz, textoIa, openFinance, importacao }

/// Entidade pura de lançamento financeiro com valor estritamente em centavos inteiros.
class TransactionEntity {
  const TransactionEntity({
    required this.id,
    required this.userId,
    required this.valorCentavos,
    required this.tipo,
    required this.data,
    this.contaId,
    this.cartaoId,
    this.contaDestinoId,
    this.categoriaId,
    this.descricao = '',
    this.estabelecimento = '',
    this.status = TransactionStatus.pago,
    this.recorrenciaId,
    this.parcelaAtual,
    this.totalParcelas,
    this.origem = TransactionOrigin.manual,
    this.tags = const [],
    this.notas = '',
  }) : assert(valorCentavos > 0, 'O valor em centavos deve ser positivo.');

  final String id;
  final String userId;
  final String? contaId;
  final String? cartaoId;
  final String? contaDestinoId;
  final int valorCentavos;
  final TransactionType tipo;
  final String? categoriaId;
  final DateTime data;
  final String descricao;
  final String estabelecimento;
  final TransactionStatus status;
  final String? recorrenciaId;
  final int? parcelaAtual;
  final int? totalParcelas;
  final TransactionOrigin origem;
  final List<String> tags;
  final String notas;
}
