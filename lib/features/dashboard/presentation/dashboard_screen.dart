import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/l10n/l10n_extension.dart';
import '../../../core/router/app_routes.dart';
import '../../../core/theme/lumen_colors.dart';
import '../../../core/theme/lumen_glass_card.dart';
import '../../../core/theme/lumen_typography.dart';
import '../../../core/theme/theme_mode_provider.dart';
import '../../../core/utils/money_formatter.dart';
import '../../../data/supabase/supabase_service.dart';

/// Tela inicial (Fase 0): apresenta identidade Lumen, tokens visuais e atalhos dos módulos.
class DashboardScreen extends ConsumerWidget {
  const DashboardScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = context.l10n;
    final theme = Theme.of(context);
    final themeMode = ref.watch(themeModeProvider);
    final hideValues = ref.watch(privacyMaskProvider);
    final isDark = themeMode == ThemeMode.dark;
    // Buscar saldo real do Supabase
    final userBalanceFuture = SupabaseService().supaFetchTable(table: 'user_balances');

    return SafeArea(
      child: ListView(
        padding: const EdgeInsets.fromLTRB(20, 16, 20, 96),
        children: [
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(l10n.appName, style: theme.textTheme.headlineMedium),
                    Text(
                      l10n.appTagline,
                      style: theme.textTheme.bodySmall,
                    ),
                  ],
                ),
              ),
              IconButton(
                tooltip: hideValues
                    ? l10n.privacyShowValuesTooltip
                    : l10n.privacyHideValuesTooltip,
                onPressed: () =>
                    ref.read(privacyMaskProvider.notifier).toggle(),
                icon: Icon(
                  hideValues
                      ? Icons.visibility_off_outlined
                      : Icons.visibility_outlined,
                ),
              ),
              IconButton(
                tooltip: isDark ? l10n.themeLightLabel : l10n.themeDarkLabel,
                onPressed: () =>
                    ref.read(themeModeProvider.notifier).toggle(),
                icon: Icon(
                  isDark ? Icons.light_mode_outlined : Icons.dark_mode_outlined,
                ),
              ),
              IconButton(
                tooltip: l10n.openSettingsAction,
                onPressed: () => context.push(AppRoutes.settings),
                icon: const Icon(Icons.settings_outlined),
              ),
            ],
          ),
          const SizedBox(height: 20),
          // Card de saldo - carregando ou dados reais
          FutureBuilder(
            future: userBalanceFuture,
            builder: (context, snapshot) {
              if (snapshot.connectionState == ConnectionState.waiting) {
                return LumenGlassCard(
                  accentColor: LumenColors.primaryAmber,
                  padding: const EdgeInsets.all(24),
                  child: const Column(
                    children: [
                      CircularProgressIndicator(),
                      SizedBox(height: 16),
                      Text('Carregando saldo...'),
                    ],
                  ),
                );
              }
              if (snapshot.hasError || !snapshot.hasData || snapshot.data!.isEmpty) {
                return LumenGlassCard(
                  accentColor: LumenColors.primaryAmber,
                  padding: const EdgeInsets.all(24),
                  child: Column(
                    children: [
                      const Icon(
                        Icons.account_balance_wallet_outlined,
                        size: 40,
                        color: LumenColors.textSecondaryDark,
                      ),
                      const SizedBox(height: 16),
                      Text(
                        l10n.sampleBalanceLabel,
                        style: theme.textTheme.bodySmall,
                      ),
                      const SizedBox(height: 4),
                      Text(
                        'R$ 0,00',
                        style: LumenTypography.tabular(
                          theme.textTheme.headlineLarge ?? const TextStyle(),
                        ),
                      ),
                      const SizedBox(height: 8),
                      Text(
                        l10n.foundationSubtitle,
                        style: theme.textTheme.bodySmall,
                        textAlign: TextAlign.center,
                      ),
                    ],
                  ),
                );
              }
              final balanceData = snapshot.data!.first;
              final balanceCents = balanceData['balance_cents'] ?? 0;
              final hideCurrent = ref.watch(privacyMaskProvider);
              return LumenGlassCard(
                accentColor: LumenColors.primaryAmber,
                padding: const EdgeInsets.all(24),
                child: Column(
                  children: [
                    Container(
                      width: 96,
                      height: 96,
                      decoration: BoxDecoration(
                        shape: BoxShape.circle,
                        gradient: const RadialGradient(
                          colors: [
                            LumenColors.primaryGold,
                            LumenColors.primaryAmber,
                            Color(0x33FFB84D),
                          ],
                        ),
                        boxShadow: [
                          BoxShadow(
                            color: LumenColors.primaryAmber.withValues(alpha: 0.35),
                            blurRadius: 28,
                            spreadRadius: 2,
                          ),
                        ],
                      ),
                      child: const Icon(
                        Icons.wb_sunny_rounded,
                        color: LumenColors.backgroundDark,
                        size: 40,
                      ),
                    ),
                    const SizedBox(height: 16),
                    Chip(
                      avatar: const Icon(
                        Icons.verified_outlined,
                        size: 16,
                        color: LumenColors.positive,
                      ),
                      label: Text(l10n.foundationReadyBadge),
                    ),
                    const SizedBox(height: 12),
                    Text(
                      l10n.sampleBalanceLabel,
                      style: theme.textTheme.bodySmall,
                    ),
                    const SizedBox(height: 4),
                    Text(
                      MoneyFormatter.formatBrl(
                        balanceCents,
                        hidden: hideCurrent,
                        hiddenMask: l10n.privacyMaskedValue,
                      ),
                      style: LumenTypography.tabular(
                        theme.textTheme.headlineLarge ?? const TextStyle(),
                      ),
                    ),
                    const SizedBox(height: 8),
                    Text(
                      l10n.foundationSubtitle,
                      style: theme.textTheme.bodySmall,
                      textAlign: TextAlign.center,
                    ),
                  ],
                ),
              );
            },
          ),
          const SizedBox(height: 16),
          Wrap(
            spacing: 12,
            runSpacing: 12,
            children: [
              _QuickRouteButton(
                label: l10n.openAccountsCardsAction,
                icon: Icons.credit_card_outlined,
                onTap: () => context.push(AppRoutes.accountsCards),
              ),
              _QuickRouteButton(
                label: l10n.openBudgetsAction,
                icon: Icons.pie_chart_outline_rounded,
                onTap: () => context.push(AppRoutes.budgets),
              ),
              _QuickRouteButton(
                label: l10n.openGoalsAction,
                icon: Icons.flag_outlined,
                onTap: () => context.push(AppRoutes.goals),
              ),
              _QuickRouteButton(
                label: l10n.openSimulatorAction,
                icon: Icons.science_outlined,
                onTap: () => context.push(AppRoutes.simulator),
              ),
              _QuickRouteButton(
                label: l10n.openSubscriptionsAction,
                icon: Icons.autorenew_rounded,
                onTap: () => context.push(AppRoutes.subscriptions),
              ),
              _QuickRouteButton(
                label: l10n.openReportsAction,
                icon: Icons.bar_chart_rounded,
                onTap: () => context.push(AppRoutes.reports),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _QuickRouteButton extends StatelessWidget {
  const _QuickRouteButton({
    required this.label,
    required this.icon,
    required this.onTap,
  });

  final String label;
  final IconData icon;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return OutlinedButton.icon(
      onPressed: onTap,
      icon: Icon(icon, size: 18),
      label: Text(label),
    );
  }
}
