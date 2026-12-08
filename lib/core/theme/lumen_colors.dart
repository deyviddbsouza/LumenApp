import 'package:material_ui/material_ui.dart';

/// Tokens de cor oficiais do design system Lumen (Seção 8).
class LumenColors {
  const LumenColors._();

  // Tema escuro (padrão)
  static const Color backgroundDark = Color(0xFF0A0E1A);
  static const Color surfaceDark = Color(0xFF11182B);
  static const Color surfaceElevatedDark = Color(0xFF18223C);
  static const Color textPrimaryDark = Color(0xFFF2F5FF);
  static const Color textSecondaryDark = Color(0xFF9AA4C0);
  static const Color glassBorderDark = Color(0x26F2F5FF);
  static const Color glassFillDark = Color(0x9911182B);
  static const Color glassHighlightDark = Color(0x14FFFFFF);

  // Tema claro (opcional, mantendo contraste mínimo AA)
  static const Color backgroundLight = Color(0xFFF4F6FB);
  static const Color surfaceLight = Color(0xFFFFFFFF);
  static const Color surfaceElevatedLight = Color(0xFFE9EEF8);
  static const Color textPrimaryLight = Color(0xFF0E1528);
  static const Color textSecondaryLight = Color(0xFF4B5675);
  static const Color glassBorderLight = Color(0x1F0E1528);
  static const Color glassFillLight = Color(0xCCFFFFFF);
  static const Color glassHighlightLight = Color(0x40FFFFFF);

  // Acentos e estados semânticos
  static const Color primaryAmber = Color(0xFFFFB84D);
  static const Color primaryGold = Color(0xFFFFD27A);
  static const Color secondaryCyan = Color(0xFF4DD6FF);
  static const Color positive = Color(0xFF3DDC97);
  static const Color warning = Color(0xFFFFB020);
  static const Color negative = Color(0xFFFF5C6C);
}
