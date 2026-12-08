import 'dart:ui';

import 'package:material_ui/material_ui.dart';

import 'lumen_colors.dart';
import 'lumen_motion.dart';

/// Cartão com efeito glassmorphism sutil (desfoque, borda de 1 px e brilho interno leve).
/// Respeita a configuração do sistema de reduzir movimento/efeitos pesados.
class LumenGlassCard extends StatelessWidget {
  const LumenGlassCard({
    required this.child,
    super.key,
    this.padding = const EdgeInsets.all(16),
    this.borderRadius = 20,
    this.accentColor,
  });

  final Widget child;
  final EdgeInsetsGeometry padding;
  final double borderRadius;
  final Color? accentColor;

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final reduceMotion = LumenMotion.reduceMotion(context);
    final fillColor =
        isDark ? LumenColors.glassFillDark : LumenColors.glassFillLight;
    final borderColor = accentColor?.withValues(alpha: 0.38) ??
        (isDark ? LumenColors.glassBorderDark : LumenColors.glassBorderLight);
    final highlightColor = isDark
        ? LumenColors.glassHighlightDark
        : LumenColors.glassHighlightLight;

    final cardBody = Container(
      padding: padding,
      decoration: BoxDecoration(
        color: fillColor,
        borderRadius: BorderRadius.circular(borderRadius),
        border: Border.all(color: borderColor, width: 1),
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [
            highlightColor,
            fillColor,
          ],
        ),
      ),
      child: child,
    );

    if (reduceMotion) {
      return ClipRRect(
        borderRadius: BorderRadius.circular(borderRadius),
        child: cardBody,
      );
    }

    return ClipRRect(
      borderRadius: BorderRadius.circular(borderRadius),
      child: BackdropFilter(
        filter: ImageFilter.blur(sigmaX: 12, sigmaY: 12),
        child: cardBody,
      ),
    );
  }
}
