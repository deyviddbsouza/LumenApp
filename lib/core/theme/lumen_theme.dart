import 'package:material_ui/material_ui.dart';

import 'lumen_colors.dart';
import 'lumen_typography.dart';

/// Temas Material 3 do Lumen (escuro por padrão, claro opcional).
class LumenTheme {
  const LumenTheme._();

  static ThemeData dark() {
    final textTheme = LumenTypography.buildTextTheme(
      primaryColor: LumenColors.textPrimaryDark,
      secondaryColor: LumenColors.textSecondaryDark,
    );

    const colorScheme = ColorScheme.dark(
      primary: LumenColors.primaryAmber,
      onPrimary: LumenColors.backgroundDark,
      primaryContainer: LumenColors.surfaceElevatedDark,
      onPrimaryContainer: LumenColors.primaryGold,
      secondary: LumenColors.secondaryCyan,
      onSecondary: LumenColors.backgroundDark,
      surface: LumenColors.surfaceDark,
      onSurface: LumenColors.textPrimaryDark,
      onSurfaceVariant: LumenColors.textSecondaryDark,
      error: LumenColors.negative,
      onError: LumenColors.backgroundDark,
      outline: LumenColors.glassBorderDark,
    );

    return _buildTheme(
      brightness: Brightness.dark,
      colorScheme: colorScheme,
      scaffoldBackground: LumenColors.backgroundDark,
      textTheme: textTheme,
    );
  }

  static ThemeData light() {
    final textTheme = LumenTypography.buildTextTheme(
      primaryColor: LumenColors.textPrimaryLight,
      secondaryColor: LumenColors.textSecondaryLight,
    );

    const colorScheme = ColorScheme.light(
      primary: Color(0xFFB36B00),
      onPrimary: Colors.white,
      primaryContainer: LumenColors.surfaceElevatedLight,
      onPrimaryContainer: LumenColors.textPrimaryLight,
      secondary: Color(0xFF007799),
      onSecondary: Colors.white,
      surface: LumenColors.surfaceLight,
      onSurface: LumenColors.textPrimaryLight,
      onSurfaceVariant: LumenColors.textSecondaryLight,
      error: Color(0xFFC62839),
      onError: Colors.white,
      outline: LumenColors.glassBorderLight,
    );

    return _buildTheme(
      brightness: Brightness.light,
      colorScheme: colorScheme,
      scaffoldBackground: LumenColors.backgroundLight,
      textTheme: textTheme,
    );
  }

  static ThemeData _buildTheme({
    required Brightness brightness,
    required ColorScheme colorScheme,
    required Color scaffoldBackground,
    required TextTheme textTheme,
  }) {
    return ThemeData(
      useMaterial3: true,
      brightness: brightness,
      colorScheme: colorScheme,
      scaffoldBackgroundColor: scaffoldBackground,
      textTheme: textTheme,
      appBarTheme: AppBarTheme(
        backgroundColor: Colors.transparent,
        elevation: 0,
        scrolledUnderElevation: 0,
        foregroundColor: colorScheme.onSurface,
        titleTextStyle: textTheme.titleLarge,
      ),
      iconButtonTheme: IconButtonThemeData(
        style: IconButton.styleFrom(
          minimumSize: const Size(48, 48),
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          minimumSize: const Size(48, 48),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(14),
          ),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          minimumSize: const Size(48, 48),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(14),
          ),
        ),
      ),
      cardTheme: CardThemeData(
        color: colorScheme.surface,
        elevation: 0,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(20),
          side: BorderSide(color: colorScheme.outline, width: 1),
        ),
      ),
    );
  }
}
