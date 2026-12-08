import 'package:material_ui/material_ui.dart';

import '../../../core/l10n/l10n_extension.dart';
import '../../../core/theme/lumen_colors.dart';
import '../../shared/presentation/feature_placeholder_screen.dart';

class AccountsAndCardsScreen extends StatelessWidget {
  const AccountsAndCardsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return FeaturePlaceholderScreen(
      title: context.l10n.screenAccountsCardsTitle,
      icon: Icons.account_balance_wallet_outlined,
      accentColor: LumenColors.secondaryCyan,
    );
  }
}
