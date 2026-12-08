import 'package:material_ui/material_ui.dart';

import '../../../core/l10n/l10n_extension.dart';
import '../../../core/theme/lumen_colors.dart';
import '../../shared/presentation/feature_placeholder_screen.dart';

class ForecastScreen extends StatelessWidget {
  const ForecastScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return FeaturePlaceholderScreen(
      title: context.l10n.screenForecastTitle,
      icon: Icons.timeline_rounded,
      accentColor: LumenColors.secondaryCyan,
      showAppBar: false,
    );
  }
}
