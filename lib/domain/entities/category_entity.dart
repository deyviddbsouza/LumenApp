/// Tipo de categoria financeira.
enum CategoryType { receita, despesa }

/// Entidade pura de categoria (padrão do sistema ou personalizada).
class CategoryEntity {
  const CategoryEntity({
    required this.id,
    required this.nome,
    required this.icone,
    required this.corHex,
    required this.tipo,
    this.userId,
    this.categoriaPaiId,
    this.ehPadrao = false,
  });

  final String id;
  final String? userId;
  final String nome;
  final String icone;
  final String corHex;
  final CategoryType tipo;
  final String? categoriaPaiId;
  final bool ehPadrao;
}
