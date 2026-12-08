import 'package:material_ui/material_ui.dart';

import '../../../core/l10n/l10n_extension.dart';
import '../../../core/theme/lumen_colors.dart';
import '../../shared/presentation/feature_placeholder_screen.dart';

class BudgetsScreen extends StatelessWidget {
  const BudgetsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return FeaturePlaceholderScreen(
      title: context.l10n.screenBudgetsTitle,
      icon: Icons.pie_chart_outline_rounded,
      accentColor: LumenColors.warning,
    );
  }
}
