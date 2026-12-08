import 'package:material_ui/material_ui.dart';

import '../../../core/l10n/l10n_extension.dart';
import '../../../core/theme/lumen_colors.dart';
import '../../shared/presentation/feature_placeholder_screen.dart';

class TransactionsScreen extends StatelessWidget {
  const TransactionsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return FeaturePlaceholderScreen(
      title: context.l10n.screenTransactionsTitle,
      icon: Icons.swap_horiz_rounded,
      accentColor: LumenColors.secondaryCyan,
      showAppBar: false,
    );
  }
}

class QuickLaunchScreen extends StatelessWidget {
  const QuickLaunchScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return FeaturePlaceholderScreen(
      title: context.l10n.quickLaunchTitle,
      icon: Icons.flash_on_rounded,
      accentColor: LumenColors.primaryAmber,
    );
  }
}

class TransactionDetailScreen extends StatelessWidget {
  const TransactionDetailScreen({required this.transactionId, super.key});

  final String transactionId;

  @override
  Widget build(BuildContext context) {
    return FeaturePlaceholderScreen(
      title: context.l10n.screenTransactionDetailTitle,
      icon: Icons.receipt_long_outlined,
      accentColor: LumenColors.secondaryCyan,
    );
  }
}
