import 'package:google_fonts/google_fonts.dart';
import 'package:material_ui/material_ui.dart';

/// Tipografia Lumen: Sora para títulos geométricos e Inter para leitura e números tabulares.
class LumenTypography {
  const LumenTypography._();

  static TextTheme buildTextTheme({
    required Color primaryColor,
    required Color secondaryColor,
  }) {
    final baseInter = GoogleFonts.interTextTheme();
    final displaySora = GoogleFonts.soraTextTheme();

    return baseInter.copyWith(
      displayLarge: displaySora.displayLarge?.copyWith(
        color: primaryColor,
        fontWeight: FontWeight.w700,
        letterSpacing: -0.5,
      ),
      displayMedium: displaySora.displayMedium?.copyWith(
        color: primaryColor,
        fontWeight: FontWeight.w700,
        letterSpacing: -0.3,
      ),
      headlineLarge: displaySora.headlineLarge?.copyWith(
        color: primaryColor,
        fontWeight: FontWeight.w600,
      ),
      headlineMedium: displaySora.headlineMedium?.copyWith(
        color: primaryColor,
        fontWeight: FontWeight.w600,
      ),
      headlineSmall: displaySora.headlineSmall?.copyWith(
        color: primaryColor,
        fontWeight: FontWeight.w600,
      ),
      titleLarge: displaySora.titleLarge?.copyWith(
        color: primaryColor,
        fontWeight: FontWeight.w600,
      ),
      titleMedium: baseInter.titleMedium?.copyWith(
        color: primaryColor,
        fontWeight: FontWeight.w600,
      ),
      titleSmall: baseInter.titleSmall?.copyWith(
        color: secondaryColor,
        fontWeight: FontWeight.w600,
      ),
      bodyLarge: baseInter.bodyLarge?.copyWith(color: primaryColor),
      bodyMedium: baseInter.bodyMedium?.copyWith(color: primaryColor),
      bodySmall: baseInter.bodySmall?.copyWith(color: secondaryColor),
      labelLarge: baseInter.labelLarge?.copyWith(
        color: primaryColor,
        fontWeight: FontWeight.w600,
      ),
      labelMedium: baseInter.labelMedium?.copyWith(color: secondaryColor),
      labelSmall: baseInter.labelSmall?.copyWith(color: secondaryColor),
    );
  }

  /// Estilo com algarismos tabulares para alinhamento estável de valores monetários.
  static TextStyle tabular(TextStyle base) {
    return base.copyWith(
      fontFeatures: const [FontFeature.tabularFigures()],
    );
  }
}
